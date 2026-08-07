import {
  newId,
  nowIso,
  slugify,
  type Asset,
  type GameObject,
  type Link,
  type ObjectType,
  type Prompt,
} from '@starframe/db'
import { In, Like } from 'typeorm'
import { badRequest, conflict, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import {
  extractRefs,
  parseRef,
  resolveRefs,
  stripRefs,
  type ResolvedRef,
} from './refs.js'
import { getType, renderBodyTemplate, validateFieldValues } from './types.js'
import { assertCanWrite, type Actor } from './scope.js'

export function buildRef(typeKey: string, title: string, namespace = 'main'): string {
  return `${typeKey}:${namespace}/${slugify(title)}`
}

/**
 * Everything a search should match, flattened into one lowercased string.
 *
 * Written in the same save as the body it derives from, so it cannot drift.
 * Link syntax is stripped: searching for "eastmarch" should find the page that
 * says `[[place:main/eastmarch]]`, and searching for "place" should not.
 */
export function buildSearchText(object: {
  ref: string
  title: string
  body: string
  fields: Record<string, unknown>
}): string {
  const fieldText = Object.values(object.fields)
    .map((v) => (Array.isArray(v) ? v.join(' ') : String(v ?? '')))
    .join(' ')
  return [object.ref, object.title, stripRefs(object.body), fieldText]
    .join(' \n ')
    .toLowerCase()
    .slice(0, 20000)
}

export async function listObjects(
  ctx: Ctx,
  projectId: string,
  opts: { typeKey?: string; q?: string; limit?: number } = {},
) {
  const where: Record<string, unknown> = { projectId, tombstoned: 0 }
  if (opts.typeKey) where.typeKey = opts.typeKey
  // Searching the denormalized column rather than the title is the difference
  // between "find the page called Eastmarch" and "find the pages that talk
  // about Eastmarch", and only one of those is search.
  if (opts.q) where.searchText = Like(`%${opts.q.toLowerCase()}%`)
  return ctx.objects.find({
    where,
    order: { updatedAt: 'DESC' },
    take: opts.limit ?? 200,
  })
}

export async function getObject(
  ctx: Ctx,
  projectId: string,
  ref: string,
): Promise<GameObject> {
  const direct = await ctx.objects.findOneBy({ projectId, ref })
  if (direct) return direct
  // A rename must never break a link, so aliases resolve too.
  const all = await ctx.objects.findBy({ projectId })
  const aliased = all.find((o) => o.aliases.includes(ref))
  if (aliased) return aliased
  throw notFound(`object "${ref}"`)
}

export async function createObject(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    typeKey: string
    title: string
    body?: string
    fields?: Record<string, unknown>
    namespace?: string
  },
): Promise<GameObject> {
  const type = await getType(ctx, projectId, input.typeKey)
  await assertCanWrite(ctx, projectId, actor, input.typeKey)

  const title = input.title.trim()
  if (!title) throw badRequest('an object needs a title')

  let ref = buildRef(input.typeKey, title, input.namespace)
  // Refs are the link target, so collisions get a suffix rather than an error.
  if (await ctx.objects.findOneBy({ projectId, ref })) {
    ref = `${ref}-${Math.random().toString(36).slice(2, 6)}`
  }

  const fields = await validateFieldValues(ctx, projectId, type, input.fields ?? {}, {})

  // A new page starts as the shape its type declares, not as an empty box —
  // and it is the same shape whether a human or an agent created it, which is
  // the only way generated pages stay consistent with authored ones.
  const body =
    input.body !== undefined && input.body !== ''
      ? input.body
      : renderBodyTemplate(type.bodyTemplate, { title, fields })

  const now = nowIso()
  const object = await ctx.objects.save(
    ctx.objects.create({
      id: newId('obj'),
      projectId,
      ref,
      typeKey: input.typeKey,
      title,
      body,
      fields,
      aliases: [],
      searchText: buildSearchText({ ref, title, body, fields }),
      coverAssetId: null,
      trust: actor.id.startsWith('agent:') ? 'generated' : 'authored',
      actor: actor.id,
      tombstoned: 0,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }),
  )

  await syncProseLinks(ctx, projectId, object.ref, object.body)
  await syncFieldLinks(ctx, projectId, object, type)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'object.create',
    target: ref,
    cardId: actor.cardId,
    detail: { type: input.typeKey, title },
  })
  return object
}

export async function updateObject(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  ref: string,
  patch: { title?: string; body?: string; fields?: Record<string, unknown>; coverAssetId?: string | null },
  expectRevision?: number,
): Promise<GameObject> {
  const object = await getObject(ctx, projectId, ref)
  await assertCanWrite(ctx, projectId, actor, object.typeKey)
  const type = await getType(ctx, projectId, object.typeKey)

  // Optimistic concurrency. Refused, never merged — a silent last-write-wins is
  // how one agent quietly deletes another's paragraph.
  if (expectRevision !== undefined && expectRevision !== object.revision) {
    throw conflict('this object changed since you read it', {
      yours: expectRevision,
      current: object.revision,
      ref: object.ref,
    })
  }

  const changed: string[] = []
  if (patch.title !== undefined && patch.title.trim() !== object.title) {
    object.title = patch.title.trim()
    changed.push('title')
  }
  if (patch.body !== undefined && patch.body !== object.body) {
    object.body = patch.body
    changed.push('body')
  }
  if (patch.fields !== undefined) {
    object.fields = await validateFieldValues(ctx, projectId, type, patch.fields, object.fields)
    changed.push('fields')
  }
  if (patch.coverAssetId !== undefined && patch.coverAssetId !== object.coverAssetId) {
    object.coverAssetId = patch.coverAssetId
    changed.push('cover')
  }
  if (changed.length === 0) return object

  object.revision += 1
  object.updatedAt = nowIso()
  object.searchText = buildSearchText(object)
  const saved = await ctx.objects.save(object)

  await syncProseLinks(ctx, projectId, saved.ref, saved.body)
  await syncFieldLinks(ctx, projectId, saved, type)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'object.update',
    target: saved.ref,
    cardId: actor.cardId,
    detail: { changed, revision: saved.revision },
  })
  return saved
}

/**
 * Delete refuses when anything still points here. `tombstone` keeps the ref
 * resolving, because silent link rot in a graph a stranger later reads is worse
 * than a refused command.
 */
export async function deleteObject(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  ref: string,
  mode: 'refuse' | 'tombstone' = 'refuse',
): Promise<{ deleted: boolean; tombstoned: boolean; backlinks: number }> {
  const object = await getObject(ctx, projectId, ref)
  await assertCanWrite(ctx, projectId, actor, object.typeKey)

  const incoming = await ctx.links.countBy({ projectId, to: object.ref })
  if (incoming > 0 && mode === 'refuse') {
    throw conflict(`${incoming} ${incoming === 1 ? 'page links' : 'pages link'} here`, {
      backlinks: incoming,
      ref: object.ref,
    })
  }

  if (incoming > 0) {
    object.tombstoned = 1
    object.updatedAt = nowIso()
    await ctx.objects.save(object)
    await logActivity(ctx, projectId, {
      actor: actor.id,
      roleKey: actor.roleKey,
      action: 'object.tombstone',
      target: object.ref,
      cardId: actor.cardId,
      detail: { backlinks: incoming },
    })
    return { deleted: false, tombstoned: true, backlinks: incoming }
  }

  await ctx.links.delete({ projectId, from: object.ref })
  await ctx.objects.delete({ id: object.id })
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'object.delete',
    target: object.ref,
    cardId: actor.cardId,
  })
  return { deleted: true, tombstoned: false, backlinks: 0 }
}

// ---- links ----------------------------------------------------------------

/**
 * Re-derive the `mentions` links a body implies.
 *
 * Takes a REF rather than an object, so a card's body goes through the exact
 * same path as a page's. That single change is what makes `#412` on a character
 * page and `[[character:main/aldric]]` on a card the same fact, and it is why
 * backlinks now cross the wiki/board boundary without either module knowing the
 * other exists.
 *
 * Only `prose`-origin links are cleared: an authored link with a chosen
 * relation is a human decision and is never collateral damage of a save.
 */
export async function syncProseLinks(
  ctx: Ctx,
  projectId: string,
  fromRef: string,
  body: string,
): Promise<void> {
  const refs = extractRefs(body).filter((r) => r !== fromRef)
  await ctx.links.delete({ projectId, from: fromRef, relation: 'mentions', origin: 'prose' })
  if (refs.length === 0) return
  const now = nowIso()
  await ctx.links.save(
    refs.map((to) =>
      ctx.links.create({
        id: newId('link'),
        projectId,
        from: fromRef,
        relation: 'mentions',
        to,
        attrs: {},
        origin: 'prose',
        createdAt: now,
      }),
    ),
  )
}

/**
 * Re-derive the links a `ref` field implies.
 *
 * A typed field pointing at another object and a link between those two objects
 * are the same fact. Storing it twice guarantees they eventually disagree, so
 * the field is the input and the link is derived from it.
 */
export async function syncFieldLinks(
  ctx: Ctx,
  projectId: string,
  object: GameObject,
  type: ObjectType,
): Promise<void> {
  const wanted: Array<{ relation: string; to: string }> = []
  for (const field of type.fields) {
    if (field.type !== 'ref' && field.type !== 'reflist') continue
    if (!field.relation) continue
    const value = object.fields[field.key]
    const refs = (Array.isArray(value) ? value : [value])
      .map((v) => String(v ?? '').trim())
      .filter(Boolean)
    for (const to of refs) wanted.push({ relation: field.relation, to })
  }

  await ctx.links.delete({ projectId, from: object.ref, origin: 'field' })
  if (wanted.length === 0) return
  const now = nowIso()
  await ctx.links.save(
    wanted.map((w) =>
      ctx.links.create({
        id: newId('link'),
        projectId,
        from: object.ref,
        relation: w.relation,
        to: w.to,
        attrs: {},
        origin: 'field',
        createdAt: now,
      }),
    ),
  )
}

export async function addLink(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: { from: string; relation: string; to: string; attrs?: Record<string, unknown> },
): Promise<Link> {
  const relation = await ctx.relations.findOneBy({ projectId, key: input.relation })
  if (!relation) throw badRequest(`unknown relation "${input.relation}"`)

  const [from, to] = await resolveRefs(ctx, projectId, [input.from, input.to])
  if (!from?.exists) throw badRequest(`"${input.from}" does not exist`)
  if (!to?.exists) throw badRequest(`"${input.to}" does not exist`)

  // Only objects carry a type, so only objects can be scope-checked or
  // domain-checked. A card citing a page is a board action, not a graph write.
  if (from.entity === 'object' && from.typeKey) {
    await assertCanWrite(ctx, projectId, actor, from.typeKey)
  }

  // A declared vocabulary is the difference between a relational graph and a
  // pile of triples, so the ends are checked rather than trusted.
  if (relation.fromTypes.length && (!from.typeKey || !relation.fromTypes.includes(from.typeKey))) {
    throw badRequest(`${relation.key} cannot start at a ${from.typeKey ?? from.entity}`, {
      allowed: relation.fromTypes,
    })
  }
  if (relation.toTypes.length && (!to.typeKey || !relation.toTypes.includes(to.typeKey))) {
    throw badRequest(`${relation.key} cannot point at a ${to.typeKey ?? to.entity}`, {
      allowed: relation.toTypes,
    })
  }

  const existing = await ctx.links.findOneBy({
    projectId,
    from: from.ref,
    relation: relation.key,
    to: to.ref,
  })
  if (existing) return existing

  const link = await ctx.links.save(
    ctx.links.create({
      id: newId('link'),
      projectId,
      from: from.ref,
      relation: relation.key,
      to: to.ref,
      attrs: input.attrs ?? {},
      origin: 'authored',
      createdAt: nowIso(),
    }),
  )
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'link.create',
    target: `${from.ref} ${relation.key} ${to.ref}`,
    cardId: actor.cardId,
  })
  return link
}

/**
 * Removing a link is a write to the thing it starts from, so it is scoped like
 * one.
 *
 * This path used to take no actor at all, which meant an agent could delete any
 * relationship in the project regardless of the role it was wearing. A delete
 * you are not allowed to make must be refused, not merely uncommon.
 */
export async function removeLink(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  id: string,
): Promise<void> {
  const link = await ctx.links.findOneBy({ projectId, id })
  if (!link) throw notFound('link')

  // Only objects carry a type, so only they can be scope-checked — the same
  // asymmetry `addLink` works around. A link starting at a card is a board
  // action and is governed by the board's own scope.
  const from = await ctx.objects.findOneBy({ projectId, ref: link.from })
  if (from) {
    await assertCanWrite(ctx, projectId, actor, from.typeKey)
  } else if (parseRef(link.from)?.entity === 'object') {
    // An object ref that resolves to nothing cannot be scope-checked. Refuse
    // rather than fall open: an unresolvable owner is exactly when it matters.
    throw conflict('the object this link starts from no longer exists', { from: link.from })
  }

  await ctx.links.delete({ projectId, id })
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'link.delete',
    target: `${link.from} ${link.relation} ${link.to}`,
    cardId: actor.cardId,
  })
}

export interface ObjectQuery {
  typeKey?: string
  titleContains?: string
  /** Exact match against one declared field. */
  field?: { key: string; equals: string | number | boolean }
  /** The object points AT this ref, optionally over one relation. */
  linkedTo?: { relation?: string; ref: string }
  /** This ref points AT the object, optionally over one relation. */
  linkedFrom?: { relation?: string; ref: string }
  includeTombstoned?: boolean
  limit?: number
}

/**
 * The relational read: type, title, field and link constraints, all ANDed.
 *
 * This lives here rather than in the MCP package because a query language that
 * only agents can reach is a second graph API. Link clauses narrow to a ref set
 * before the object scan, so a link-constrained query never walks the whole
 * table.
 */
export async function queryObjects(
  ctx: Ctx,
  projectId: string,
  q: ObjectQuery,
): Promise<GameObject[]> {
  const where: Record<string, unknown> = { projectId }
  if (q.typeKey) where.typeKey = q.typeKey
  if (q.titleContains) where.searchText = Like(`%${q.titleContains.toLowerCase()}%`)
  if (!q.includeTombstoned) where.tombstoned = 0

  let allowed: Set<string> | null = null
  const narrow = async (
    clause: { relation?: string; ref: string },
    direction: 'to' | 'from',
  ): Promise<void> => {
    const criteria: Record<string, unknown> =
      direction === 'to' ? { projectId, to: clause.ref } : { projectId, from: clause.ref }
    if (clause.relation) criteria.relation = clause.relation
    const links = await ctx.links.findBy(criteria)
    const refs = new Set(links.map((l) => (direction === 'to' ? l.from : l.to)))
    allowed = allowed ? new Set([...allowed].filter((r) => refs.has(r))) : refs
  }
  if (q.linkedTo) await narrow(q.linkedTo, 'to')
  if (q.linkedFrom) await narrow(q.linkedFrom, 'from')

  if (allowed !== null) {
    const refs = [...(allowed as Set<string>)]
    // An empty intersection is an empty answer, not "no constraint" — dropping
    // the clause here would silently return the whole project.
    if (refs.length === 0) return []
    where.ref = In(refs)
  }

  const limit = q.limit ?? 50
  const rows = await ctx.objects.find({
    where,
    order: { updatedAt: 'DESC' },
    // A field match cannot be pushed into SQL across both drivers, so it is
    // applied after a bounded fetch rather than by scanning the table.
    take: q.field ? Math.max(limit, 500) : limit,
  })

  if (!q.field) return rows
  const { key, equals } = q.field
  return rows.filter((o) => o.fields[key] === equals).slice(0, limit)
}

// ---- context --------------------------------------------------------------

export interface RefContext {
  ref: string
  resolved: ResolvedRef
  /** Present only when the ref addresses an object. */
  object: GameObject | null
  type: ObjectType | null
  outgoing: Array<{ link: Link; target: ResolvedRef }>
  /** Inverses are computed by swapping columns. Never stored, so never wrong. */
  incoming: Array<{ link: Link; source: ResolvedRef }>
  /**
   * How to name each relation in play, in both directions.
   *
   * A backlink list that says `resides_in` under a place is showing the reader
   * the forward sentence from the wrong end. The vocabulary already carries the
   * word for the other direction — `residents` — and this is what puts it in
   * front of the reader.
   */
  vocabulary: Record<string, { label: string; inverseLabel: string }>
  unresolved: string[]
  assets: Asset[]
  prompts: Prompt[]
}

/**
 * Everything a page needs about one ref, in a fixed number of queries.
 *
 * Works for ANY ref, not just objects: opening a card shows the pages that cite
 * it with the identical code path that shows a page the cards about it.
 */
export async function refContext(
  ctx: Ctx,
  projectId: string,
  rawRef: string,
): Promise<RefContext> {
  const parsed = parseRef(rawRef)
  if (!parsed) throw badRequest(`"${rawRef}" is not a valid reference`)

  let ref = parsed.raw
  let object: GameObject | null = null
  if (parsed.entity === 'object') {
    object = await getObject(ctx, projectId, ref)
    // Follow an alias to the live ref so the page shows the current identity.
    ref = object.ref
  }

  const [outLinks, inLinks] = await Promise.all([
    ctx.links.findBy({ projectId, from: ref }),
    ctx.links.findBy({ projectId, to: ref }),
  ])

  const neighbours = [...new Set([...outLinks.map((l) => l.to), ...inLinks.map((l) => l.from)])]
  const [resolvedSelf, ...resolvedNeighbours] = await resolveRefs(ctx, projectId, [
    ref,
    ...neighbours,
  ])
  const byRef = new Map(resolvedNeighbours.map((r) => [r.ref, r]))

  const [assets, prompts, type, relations] = await Promise.all([
    parsed.entity === 'object'
      ? ctx.assets.find({ where: { projectId, objectRef: ref }, order: { position: 'ASC' } })
      : Promise.resolve([]),
    parsed.entity === 'object'
      ? ctx.prompts.find({ where: { projectId, objectRef: ref }, order: { updatedAt: 'DESC' } })
      : Promise.resolve([]),
    object ? ctx.types.findOneBy({ projectId, key: object.typeKey }) : Promise.resolve(null),
    ctx.relations.findBy({ projectId }),
  ])

  const vocabulary: RefContext['vocabulary'] = {}
  for (const r of relations) {
    vocabulary[r.key] = { label: r.label, inverseLabel: r.inverseLabel }
  }

  return {
    ref,
    resolved: resolvedSelf!,
    object,
    type,
    vocabulary,
    outgoing: outLinks.map((link) => ({ link, target: byRef.get(link.to)! })),
    incoming: inLinks.map((link) => ({ link, source: byRef.get(link.from)! })),
    unresolved: outLinks.filter((l) => !byRef.get(l.to)?.exists).map((l) => l.to),
    assets,
    prompts,
  }
}

/**
 * Every ref that is pointed at but does not exist, with who points at it.
 *
 * The code has always called these "often a to-do list rather than a mistake";
 * this is the query that makes that claim actionable instead of decorative.
 */
export async function brokenLinks(ctx: Ctx, projectId: string) {
  const links = await ctx.links.findBy({ projectId })
  const targets = [...new Set(links.map((l) => l.to))]
  if (targets.length === 0) return []

  const resolved = await resolveRefs(ctx, projectId, targets)
  const broken = new Set(resolved.filter((r) => !r.exists).map((r) => r.ref))
  if (broken.size === 0) return []

  const sources = await resolveRefs(
    ctx,
    projectId,
    [...new Set(links.filter((l) => broken.has(l.to)).map((l) => l.from))],
  )
  const sourceByRef = new Map(sources.map((s) => [s.ref, s]))

  const grouped = new Map<string, ResolvedRef[]>()
  for (const link of links) {
    if (!broken.has(link.to)) continue
    const list = grouped.get(link.to) ?? []
    const source = sourceByRef.get(link.from)
    if (source) list.push(source)
    grouped.set(link.to, list)
  }

  return [...grouped.entries()].map(([ref, from]) => ({ ref, from }))
}

/** Objects of a type, batched for the wiki nav, without loading every body. */
export async function objectsByType(ctx: Ctx, projectId: string, typeKeys: string[]) {
  if (typeKeys.length === 0) return new Map<string, GameObject[]>()
  const objects = await ctx.objects.find({
    where: { projectId, tombstoned: 0, typeKey: In(typeKeys) },
    order: { title: 'ASC' },
  })
  const map = new Map<string, GameObject[]>()
  for (const object of objects) {
    const list = map.get(object.typeKey) ?? []
    list.push(object)
    map.set(object.typeKey, list)
  }
  return map
}
