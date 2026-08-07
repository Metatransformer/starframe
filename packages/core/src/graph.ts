import { newId, nowIso, slugify, type Edge, type GraphNode } from '@starframe/db'
import { In, Like } from 'typeorm'
import { badRequest, conflict, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { assertCanWrite, type Actor } from './scope.js'

const LINK_RE = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g

/** Every `[[ref]]` in a body, deduped, in order of appearance. */
export function extractLinks(body: string): string[] {
  const found = new Set<string>()
  for (const match of body.matchAll(LINK_RE)) {
    const ref = match[1]?.trim()
    if (ref) found.add(ref)
  }
  return [...found]
}

/**
 * `winters in [[place:main/eastmarch]]` → `winters in eastmarch`.
 *
 * Anything that leaves the graph for a generator, a caption or an export must
 * go through this. Link syntax is meaningful to us and noise to an image model,
 * and shipping `[[place:main/eastmarch]]` into a prompt spends real money on a
 * literal pair of brackets.
 */
export function stripLinks(input: string): string {
  return input
    .replace(/\[\[([^\]|]+)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]|]+)\]\]/g, (_m, ref: string) => {
      const tail = ref.split('/').pop() ?? ref
      return tail.replace(/-/g, ' ')
    })
}

export function buildRef(kindKey: string, title: string, namespace = 'main'): string {
  return `${kindKey}:${namespace}/${slugify(title)}`
}

export async function listKinds(ctx: Ctx, projectId: string) {
  return ctx.kinds.find({ where: { projectId }, order: { hat: 'ASC', label: 'ASC' } })
}

export async function listNodes(
  ctx: Ctx,
  projectId: string,
  opts: { kindKey?: string; q?: string; limit?: number } = {},
) {
  const where: Record<string, unknown> = { projectId, tombstoned: 0 }
  if (opts.kindKey) where.kindKey = opts.kindKey
  if (opts.q) where.title = Like(`%${opts.q}%`)
  return ctx.nodes.find({
    where,
    order: { updatedAt: 'DESC' },
    take: opts.limit ?? 200,
  })
}

export interface NodeQuery {
  kindKey?: string
  titleContains?: string
  /** Exact match against one declared field. */
  field?: { key: string; equals: string | number | boolean }
  /** The node points AT this ref, optionally over one predicate. */
  linkedTo?: { predicate?: string; ref: string }
  /** This ref points AT the node, optionally over one predicate. */
  linkedFrom?: { predicate?: string; ref: string }
  includeTombstoned?: boolean
  limit?: number
}

/**
 * The relational read: kind, title, field and link constraints, all ANDed.
 *
 * This lives here rather than in the MCP package because a query language that
 * only agents can reach is a second graph API. Edge clauses narrow to a ref set
 * before the node scan, so a link-constrained query never walks the whole table.
 */
export async function queryNodes(
  ctx: Ctx,
  projectId: string,
  q: NodeQuery,
): Promise<GraphNode[]> {
  const where: Record<string, unknown> = { projectId }
  if (q.kindKey) where.kindKey = q.kindKey
  if (q.titleContains) where.title = Like(`%${q.titleContains}%`)
  if (!q.includeTombstoned) where.tombstoned = 0

  let allowed: Set<string> | null = null
  const narrow = async (
    clause: { predicate?: string; ref: string },
    direction: 'to' | 'from',
  ): Promise<void> => {
    const criteria: Record<string, unknown> =
      direction === 'to' ? { projectId, object: clause.ref } : { projectId, subject: clause.ref }
    if (clause.predicate) criteria.predicate = clause.predicate
    const edges = await ctx.edges.findBy(criteria)
    const refs = new Set(edges.map((e) => (direction === 'to' ? e.subject : e.object)))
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
  const rows = await ctx.nodes.find({
    where,
    order: { updatedAt: 'DESC' },
    // A field match cannot be pushed into SQL across both drivers, so it is
    // applied after a bounded fetch rather than by scanning the table.
    take: q.field ? Math.max(limit, 500) : limit,
  })

  if (!q.field) return rows
  const { key, equals } = q.field
  return rows.filter((n) => n.fields[key] === equals).slice(0, limit)
}

export async function getNode(ctx: Ctx, projectId: string, ref: string): Promise<GraphNode> {
  const direct = await ctx.nodes.findOneBy({ projectId, ref })
  if (direct) return direct
  // A rename must never break a link, so aliases resolve too.
  const all = await ctx.nodes.findBy({ projectId })
  const aliased = all.find((n) => n.aliases.includes(ref))
  if (aliased) return aliased
  throw notFound(`node "${ref}"`)
}

export async function createNode(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: { kindKey: string; title: string; body?: string; fields?: Record<string, unknown> },
): Promise<GraphNode> {
  const kind = await ctx.kinds.findOneBy({ projectId, key: input.kindKey })
  if (!kind) throw badRequest(`unknown kind "${input.kindKey}"`, { kind: input.kindKey })
  await assertCanWrite(ctx, projectId, actor, input.kindKey)

  const title = input.title.trim()
  if (!title) throw badRequest('a node needs a title')

  let ref = buildRef(input.kindKey, title)
  // Refs are the link target, so collisions get a suffix rather than an error.
  if (await ctx.nodes.findOneBy({ projectId, ref })) {
    ref = `${ref}-${Math.random().toString(36).slice(2, 6)}`
  }

  const now = nowIso()
  const node = await ctx.nodes.save(
    ctx.nodes.create({
      id: newId('node'),
      projectId,
      ref,
      kindKey: input.kindKey,
      title,
      body: input.body ?? '',
      fields: input.fields ?? {},
      aliases: [],
      trust: actor.id.startsWith('agent:') ? 'generated' : 'authored',
      actor: actor.id,
      tombstoned: 0,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }),
  )

  await syncMentionEdges(ctx, projectId, node)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'node.create',
    target: ref,
    cardId: actor.cardId,
    detail: { kind: input.kindKey, title },
  })
  return node
}

export async function updateNode(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  ref: string,
  patch: { title?: string; body?: string; fields?: Record<string, unknown> },
  expectRevision?: number,
): Promise<GraphNode> {
  const node = await getNode(ctx, projectId, ref)
  await assertCanWrite(ctx, projectId, actor, node.kindKey)

  // Optimistic concurrency. Refused, never merged — a silent last-write-wins is
  // how one agent quietly deletes another's paragraph.
  if (expectRevision !== undefined && expectRevision !== node.revision) {
    throw conflict('this node changed since you read it', {
      yours: expectRevision,
      current: node.revision,
      ref: node.ref,
    })
  }

  const changed: string[] = []
  if (patch.title !== undefined && patch.title !== node.title) {
    node.title = patch.title.trim()
    changed.push('title')
  }
  if (patch.body !== undefined && patch.body !== node.body) {
    node.body = patch.body
    changed.push('body')
  }
  if (patch.fields !== undefined) {
    node.fields = { ...node.fields, ...patch.fields }
    changed.push('fields')
  }
  if (changed.length === 0) return node

  node.revision += 1
  node.updatedAt = nowIso()
  const saved = await ctx.nodes.save(node)

  await syncMentionEdges(ctx, projectId, saved)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'node.update',
    target: saved.ref,
    cardId: actor.cardId,
    detail: { changed, revision: saved.revision },
  })
  return saved
}

/**
 * Delete refuses when anything still points here. `--tombstone` keeps the ref
 * resolving, because silent link rot in a graph a stranger later reads is worse
 * than a refused command.
 */
export async function deleteNode(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  ref: string,
  mode: 'refuse' | 'tombstone' = 'refuse',
): Promise<{ deleted: boolean; tombstoned: boolean; backlinks: number }> {
  const node = await getNode(ctx, projectId, ref)
  await assertCanWrite(ctx, projectId, actor, node.kindKey)

  const incoming = await ctx.edges.countBy({ projectId, object: node.ref })
  if (incoming > 0 && mode === 'refuse') {
    throw conflict(`${incoming} node(s) still link here`, { backlinks: incoming, ref: node.ref })
  }

  if (incoming > 0) {
    node.tombstoned = 1
    node.updatedAt = nowIso()
    await ctx.nodes.save(node)
    await logActivity(ctx, projectId, {
      actor: actor.id,
      hatKey: actor.hatKey,
      action: 'node.tombstone',
      target: node.ref,
      cardId: actor.cardId,
      detail: { backlinks: incoming },
    })
    return { deleted: false, tombstoned: true, backlinks: incoming }
  }

  await ctx.edges.delete({ projectId, subject: node.ref })
  await ctx.nodes.delete({ id: node.id })
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'node.delete',
    target: node.ref,
    cardId: actor.cardId,
  })
  return { deleted: true, tombstoned: false, backlinks: 0 }
}

/**
 * `mentions` edges are derived from the prose on every save, which is what makes
 * backlinks work in the editor without anyone maintaining a link table by hand.
 * Authored edges (other predicates) are left alone.
 */
export async function syncMentionEdges(
  ctx: Ctx,
  projectId: string,
  node: GraphNode,
): Promise<void> {
  const refs = extractLinks(node.body)
  await ctx.edges.delete({ projectId, subject: node.ref, predicate: 'mentions' })
  if (refs.length === 0) return
  const now = nowIso()
  await ctx.edges.save(
    refs.map((object) =>
      ctx.edges.create({
        id: newId('edge'),
        projectId,
        subject: node.ref,
        predicate: 'mentions',
        object,
        attrs: {},
        origin: 'inline',
        createdAt: now,
      }),
    ),
  )
}

export async function addEdge(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: { subject: string; predicate: string; object: string; attrs?: Record<string, unknown> },
): Promise<Edge> {
  const predicate = await ctx.predicates.findOneBy({ projectId, key: input.predicate })
  if (!predicate) throw badRequest(`unknown predicate "${input.predicate}"`)

  const subject = await getNode(ctx, projectId, input.subject)
  const object = await getNode(ctx, projectId, input.object)
  await assertCanWrite(ctx, projectId, actor, subject.kindKey)

  // A declared vocabulary is the difference between a relational graph and a
  // pile of triples, so domain and range are checked rather than trusted.
  if (predicate.domain.length && !predicate.domain.includes(subject.kindKey)) {
    throw badRequest(`${predicate.key} cannot start at a ${subject.kindKey}`, {
      allowed: predicate.domain,
    })
  }
  if (predicate.range.length && !predicate.range.includes(object.kindKey)) {
    throw badRequest(`${predicate.key} cannot point at a ${object.kindKey}`, {
      allowed: predicate.range,
    })
  }

  const existing = await ctx.edges.findOneBy({
    projectId,
    subject: subject.ref,
    predicate: predicate.key,
    object: object.ref,
  })
  if (existing) return existing

  const edge = await ctx.edges.save(
    ctx.edges.create({
      id: newId('edge'),
      projectId,
      subject: subject.ref,
      predicate: predicate.key,
      object: object.ref,
      attrs: input.attrs ?? {},
      origin: 'inline',
      createdAt: nowIso(),
    }),
  )
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'edge.create',
    target: `${subject.ref} ${predicate.key} ${object.ref}`,
    cardId: actor.cardId,
  })
  return edge
}

/**
 * Removing an edge is a write to the subject, so it is scoped like one.
 *
 * This path used to take no actor at all, which meant an agent could delete any
 * relationship in the project regardless of its hat. A delete you are not
 * allowed to make must be refused, not merely uncommon.
 */
export async function removeEdge(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  id: string,
): Promise<void> {
  const edge = await ctx.edges.findOneBy({ projectId, id })
  if (!edge) throw notFound('edge')

  const subject = await ctx.nodes.findOneBy({ projectId, ref: edge.subject })
  // A dangling subject cannot be scope-checked against a kind. Refuse rather
  // than fall open: an unresolvable owner is exactly when a check matters.
  if (!subject) {
    throw conflict('the subject of this edge no longer exists', { subject: edge.subject })
  }
  await assertCanWrite(ctx, projectId, actor, subject.kindKey)

  await ctx.edges.delete({ projectId, id })
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'edge.delete',
    target: `${edge.subject} ${edge.predicate} ${edge.object}`,
    cardId: actor.cardId,
  })
}

export interface NodeContext {
  node: GraphNode
  outgoing: Array<{ edge: Edge; target: GraphNode | null }>
  /** Inverses are computed by swapping columns. Never stored, so never wrong. */
  incoming: Array<{ edge: Edge; source: GraphNode | null }>
  unresolved: string[]
}

export async function nodeContext(
  ctx: Ctx,
  projectId: string,
  ref: string,
): Promise<NodeContext> {
  const node = await getNode(ctx, projectId, ref)
  const [out, inc] = await Promise.all([
    ctx.edges.findBy({ projectId, subject: node.ref }),
    ctx.edges.findBy({ projectId, object: node.ref }),
  ])

  const refs = [...new Set([...out.map((e) => e.object), ...inc.map((e) => e.subject)])]
  const related = refs.length
    ? await ctx.nodes.findBy({ projectId, ref: In(refs) })
    : []
  const byRef = new Map(related.map((n) => [n.ref, n]))

  return {
    node,
    outgoing: out.map((edge) => ({ edge, target: byRef.get(edge.object) ?? null })),
    incoming: inc.map((edge) => ({ edge, source: byRef.get(edge.subject) ?? null })),
    unresolved: out.filter((e) => !byRef.has(e.object)).map((e) => e.object),
  }
}
