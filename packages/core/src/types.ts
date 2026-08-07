import {
  newId,
  nowIso,
  slugify,
  type ObjectType,
  type Relation,
  type TypeField,
} from '@gamestack/db'
import { badRequest, conflict, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { isReservedScheme, parseRef, RESERVED_SCHEMES } from './refs.js'
import type { Actor } from './scope.js'

/**
 * TYPES ARE OBJECTS, NOT TEMPLATE OUTPUT.
 *
 * v0.1 shipped a type registry with no way to write to it: types arrived from a
 * 500-line literal in `templates.ts` and could never be changed. That made the
 * kernel's central claim — "it does not know what a character is, `character`
 * is a row installed by a template" — true in the type system and false in
 * practice, because you could not install a different row.
 *
 * This file is the write path that makes the claim honest.
 */

const KEY_RE = /^[a-z][a-z0-9-]*$/

/**
 * Re-exported so the API and the schema editor can explain each trait without
 * either of them importing the DB package directly.
 */
export { TRAITS } from '@gamestack/db'

export const FIELD_TYPES: TypeField['type'][] = [
  'string',
  'text',
  'markdown',
  'number',
  'boolean',
  'select',
  'multiselect',
  'ref',
  'reflist',
  'list',
  'url',
  'date',
  'color',
  'image',
]

export async function listRelations(ctx: Ctx, projectId: string): Promise<Relation[]> {
  return ctx.relations.find({ where: { projectId }, order: { key: 'ASC' } })
}

/**
 * Extend the link vocabulary.
 *
 * A relation has to exist before a field can use it — an undeclared relation is
 * an error, not a shrug. That rule is only defensible if there is a way to
 * declare one, which v0.1 did not have: the vocabulary was whatever the template
 * seeded, forever. Defining a custom type with a ref field was therefore limited
 * to relations someone else had guessed you would need.
 *
 * `fromTypes`/`toTypes` default to empty, meaning any. Narrowing them is a
 * later decision, and an empty list never wrongly rejects a link.
 */
export async function createRelation(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    key: string
    label?: string
    inverseLabel?: string
    fromTypes?: string[]
    toTypes?: string[]
    cardinality?: Relation['cardinality']
  },
): Promise<Relation> {
  // Relation keys read as verbs in prose (`resides_in`), so underscores rather
  // than the hyphens slugify would otherwise produce.
  const key = slugify(String(input.key ?? '')).replace(/-/g, '_')
  if (!key) throw badRequest('a relation needs a key')
  if (await ctx.relations.findOneBy({ projectId, key })) {
    throw conflict(`a relation called "${key}" already exists`, { key })
  }

  const label = String(input.label ?? '').trim() || key.replace(/_/g, ' ')
  const relation = ctx.relations.create({
    id: newId('rel'),
    projectId,
    key,
    label,
    inverseLabel: String(input.inverseLabel ?? '').trim() || `${label} (inverse)`,
    fromTypes: (input.fromTypes ?? []).map(String).filter(Boolean),
    toTypes: (input.toTypes ?? []).map(String).filter(Boolean),
    cardinality: input.cardinality ?? 'many-to-many',
    source: 'user',
    createdAt: nowIso(),
  })
  await ctx.relations.save(relation)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'relation.create',
    target: `relation:${key}`,
    detail: { key, label },
  })
  return relation
}

export async function listTypes(ctx: Ctx, projectId: string): Promise<ObjectType[]> {
  return ctx.types.find({
    where: { projectId },
    order: { position: 'ASC', label: 'ASC' },
  })
}

export async function getType(ctx: Ctx, projectId: string, key: string): Promise<ObjectType> {
  const type = await ctx.types.findOneBy({ projectId, key })
  if (!type) throw notFound(`type "${key}"`)
  return type
}

/**
 * Types with their live object counts and the roles that may write them.
 *
 * `writeRoles` is DERIVED from role scopes rather than stored on the type. That
 * is the whole correction: one permission fact, read from the same place the
 * enforcement path reads it, so the schema screen cannot show you a permission
 * the writer disagrees with.
 */
export async function typesWithUsage(ctx: Ctx, projectId: string) {
  const [types, roles] = await Promise.all([
    listTypes(ctx, projectId),
    ctx.roles.find({ where: { projectId }, order: { position: 'ASC' } }),
  ])

  const counts = await ctx.objects
    .createQueryBuilder('o')
    .select('o.typeKey', 'typeKey')
    .addSelect('COUNT(1)', 'count')
    .where('o.projectId = :projectId AND o.tombstoned = 0', { projectId })
    .groupBy('o.typeKey')
    .getRawMany<{ typeKey: string; count: string | number }>()
  const byKey = new Map(counts.map((c) => [c.typeKey, Number(c.count)]))

  return types.map((type) => ({
    ...type,
    objectCount: byKey.get(type.key) ?? 0,
    writeRoles: roles.filter((r) => r.scope.write.includes(type.key)).map((r) => r.key),
    /** Roles holding a wildcard see everything; naming them separately keeps the UI honest. */
    wildcardRoles: roles
      .filter((r) => !r.scope.write.includes(type.key) && r.scope.write.some((w) => w.includes('*')))
      .map((r) => r.key),
  }))
}

function assertValidKey(key: string): void {
  if (!KEY_RE.test(key)) {
    throw badRequest(
      `"${key}" is not a valid type key — use lowercase letters, digits and dashes`,
      { key },
    )
  }
  // The address space is shared. A type called `card` would make `card:412`
  // ambiguous forever, so it is refused at the door rather than discovered
  // later by a link that resolves to the wrong thing.
  if (isReservedScheme(key)) {
    throw badRequest(`"${key}" is reserved by the reference grammar`, {
      key,
      reserved: RESERVED_SCHEMES,
    })
  }
}

/**
 * A field declaration has to be coherent before any object is written against
 * it: a `select` with no options and a `ref` pointing at a type that does not
 * exist are both schemas that can only produce broken data.
 */
export async function validateFieldDefs(
  ctx: Ctx,
  projectId: string,
  fields: TypeField[],
  selfKey?: string,
): Promise<TypeField[]> {
  const seen = new Set<string>()
  const known = new Set((await ctx.types.findBy({ projectId })).map((t) => t.key))
  if (selfKey) known.add(selfKey)
  const relations = new Set((await ctx.relations.findBy({ projectId })).map((r) => r.key))

  return fields.map((raw, index) => {
    const key = slugify(String(raw.key ?? '')).replace(/-/g, '_')
    if (!key) throw badRequest(`field ${index + 1} needs a key`)
    if (seen.has(key)) throw badRequest(`duplicate field key "${key}"`)
    seen.add(key)

    if (!FIELD_TYPES.includes(raw.type)) {
      throw badRequest(`field "${key}" has unknown type "${raw.type}"`, { types: FIELD_TYPES })
    }

    const field: TypeField = {
      key,
      label: String(raw.label ?? key).trim() || key,
      type: raw.type,
    }
    if (raw.required) field.required = true
    if (raw.summary) field.summary = true
    if (raw.help) field.help = String(raw.help)

    if (raw.type === 'select' || raw.type === 'multiselect') {
      const options = (raw.options ?? []).map((o) => String(o).trim()).filter(Boolean)
      if (options.length === 0) {
        throw badRequest(`field "${field.label}" is a ${raw.type} and needs at least one option`)
      }
      field.options = options
    }

    if (raw.type === 'ref' || raw.type === 'reflist') {
      const refTypes = (raw.refTypes ?? []).map(String).filter(Boolean)
      for (const t of refTypes) {
        if (!known.has(t)) throw badRequest(`field "${field.label}" points at unknown type "${t}"`)
      }
      field.refTypes = refTypes
      if (raw.relation) {
        if (!relations.has(raw.relation)) {
          throw badRequest(`field "${field.label}" uses undeclared relation "${raw.relation}"`, {
            relation: raw.relation,
          })
        }
        field.relation = raw.relation
      }
    }

    return field
  })
}

/**
 * Grant or revoke write access by editing the ROLES, because that is where the
 * permission lives. Passing `undefined` leaves every scope untouched.
 */
async function applyWriteRoles(
  ctx: Ctx,
  projectId: string,
  typeKey: string,
  roleKeys: string[] | undefined,
): Promise<void> {
  if (!roleKeys) return
  const wanted = new Set(roleKeys)
  const roles = await ctx.roles.findBy({ projectId })
  const touched = []

  for (const role of roles) {
    const has = role.scope.write.includes(typeKey)
    if (wanted.has(role.key) && !has) {
      role.scope = { ...role.scope, write: [...role.scope.write, typeKey] }
      role.updatedAt = nowIso()
      touched.push(role)
    } else if (!wanted.has(role.key) && has) {
      role.scope = { ...role.scope, write: role.scope.write.filter((w) => w !== typeKey) }
      role.updatedAt = nowIso()
      touched.push(role)
    }
  }

  if (touched.length) await ctx.roles.save(touched)
}

export async function createType(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    key: string
    label: string
    labelPlural?: string
    group?: string
    traits?: string[]
    glyph?: string
    description?: string
    bodyTemplate?: string
    fields?: TypeField[]
    writeRoles?: string[]
  },
): Promise<ObjectType> {
  const key = slugify(input.key || input.label)
  assertValidKey(key)

  if (await ctx.types.findOneBy({ projectId, key })) {
    throw conflict(`a type called "${key}" already exists`, { key })
  }

  const label = (input.label || key).trim()
  const fields = await validateFieldDefs(ctx, projectId, input.fields ?? [], key)
  const last = await ctx.types.findOne({ where: { projectId }, order: { position: 'DESC' } })
  const now = nowIso()

  const type = await ctx.types.save(
    ctx.types.create({
      id: newId('type'),
      projectId,
      key,
      label,
      labelPlural: (input.labelPlural || `${label}s`).trim(),
      group: input.group?.trim() || 'World',
      traits: input.traits ?? [],
      glyph: input.glyph?.slice(0, 4) || '◆',
      description: input.description ?? '',
      bodyTemplate: input.bodyTemplate ?? '',
      fields,
      position: (last?.position ?? 0) + 1,
      source: 'user',
      createdAt: now,
      updatedAt: now,
    }),
  )

  // A type nobody may write is a type nobody can use. Defaulting to "whoever
  // created it" beats defaulting to nobody and letting the author discover the
  // problem when their first save is refused.
  await applyWriteRoles(
    ctx,
    projectId,
    key,
    input.writeRoles ?? (actor.roleKey ? [actor.roleKey] : []),
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'type.create',
    target: `type:${key}`,
    detail: { key, label, fields: fields.length, traits: type.traits },
  })
  return type
}

export async function updateType(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
  patch: {
    label?: string
    labelPlural?: string
    group?: string
    traits?: string[]
    glyph?: string
    description?: string
    bodyTemplate?: string
    fields?: TypeField[]
    position?: number
    writeRoles?: string[]
  },
): Promise<ObjectType> {
  const type = await getType(ctx, projectId, key)

  if (patch.label !== undefined) type.label = patch.label.trim() || type.label
  if (patch.labelPlural !== undefined) {
    type.labelPlural = patch.labelPlural.trim() || type.labelPlural
  }
  if (patch.group !== undefined) type.group = patch.group.trim() || 'World'
  if (patch.traits !== undefined) type.traits = patch.traits
  if (patch.glyph !== undefined) type.glyph = patch.glyph.slice(0, 4) || '◆'
  if (patch.description !== undefined) type.description = patch.description
  if (patch.bodyTemplate !== undefined) type.bodyTemplate = patch.bodyTemplate
  if (patch.position !== undefined) type.position = patch.position
  if (patch.fields !== undefined) {
    type.fields = await validateFieldDefs(ctx, projectId, patch.fields, key)
  }
  type.updatedAt = nowIso()

  const saved = await ctx.types.save(type)
  await applyWriteRoles(ctx, projectId, key, patch.writeRoles)

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'type.update',
    target: `type:${key}`,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

/**
 * Rename a type's key and carry every ref that used it.
 *
 * A type key is the first segment of every object ref, so renaming one without
 * migrating is how you break a thousand links at once. This rewrites objects,
 * both link endpoint columns, card reference bars, prompt bindings, asset
 * bindings and role scopes in a single transaction, and pushes the old ref onto
 * each object's aliases so anything already written in prose keeps resolving.
 */
export async function renameType(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  fromKey: string,
  toKeyRaw: string,
): Promise<{ objects: number; links: number; cards: number }> {
  const type = await getType(ctx, projectId, fromKey)
  const toKey = slugify(toKeyRaw)
  assertValidKey(toKey)
  if (toKey === fromKey) return { objects: 0, links: 0, cards: 0 }
  if (await ctx.types.findOneBy({ projectId, key: toKey })) {
    throw conflict(`a type called "${toKey}" already exists`, { key: toKey })
  }

  const swap = (ref: string): string =>
    ref.startsWith(`${fromKey}:`) ? `${toKey}:${ref.slice(fromKey.length + 1)}` : ref

  let objectCount = 0
  let linkCount = 0
  let cardCount = 0

  await ctx.ds.transaction(async (m) => {
    const objectRepo = m.getRepository(ctx.objects.target)
    const linkRepo = m.getRepository(ctx.links.target)
    const cardRepo = m.getRepository(ctx.cards.target)
    const promptRepo = m.getRepository(ctx.prompts.target)
    const assetRepo = m.getRepository(ctx.assets.target)
    const typeRepo = m.getRepository(ctx.types.target)
    const roleRepo = m.getRepository(ctx.roles.target)

    const objects = await objectRepo.findBy({ projectId, typeKey: fromKey })
    for (const object of objects) {
      const previous = object.ref
      object.ref = swap(object.ref)
      object.typeKey = toKey
      // The old ref is not discarded. It becomes an alias, which is the whole
      // reason the resolver looks at aliases at all. Renaming back to a key used
      // before would otherwise leave the live ref sitting in its own alias list.
      object.aliases = [...object.aliases.filter((a) => a !== object.ref), previous].filter(
        (a, i, all) => a !== object.ref && all.indexOf(a) === i,
      )
      object.updatedAt = nowIso()
    }
    if (objects.length) await objectRepo.save(objects)
    objectCount = objects.length

    const links = await linkRepo.findBy({ projectId })
    const linksTouched = links.filter(
      (l) => l.from.startsWith(`${fromKey}:`) || l.to.startsWith(`${fromKey}:`),
    )
    for (const link of linksTouched) {
      link.from = swap(link.from)
      link.to = swap(link.to)
    }
    if (linksTouched.length) await linkRepo.save(linksTouched)
    linkCount = linksTouched.length

    const cards = await cardRepo.findBy({ projectId })
    const cardsTouched = cards.filter(
      (c) => c.refs.some((r) => r.startsWith(`${fromKey}:`)) || c.body.includes(`${fromKey}:`),
    )
    for (const card of cardsTouched) {
      card.refs = card.refs.map(swap)
      card.body = card.body.split(`${fromKey}:`).join(`${toKey}:`)
      card.updatedAt = nowIso()
    }
    if (cardsTouched.length) await cardRepo.save(cardsTouched)
    cardCount = cardsTouched.length

    const prompts = await promptRepo.findBy({ projectId })
    const promptsTouched = prompts.filter(
      (p) => p.objectRef?.startsWith(`${fromKey}:`) || p.styleRef?.startsWith(`${fromKey}:`),
    )
    for (const prompt of promptsTouched) {
      if (prompt.objectRef) prompt.objectRef = swap(prompt.objectRef)
      if (prompt.styleRef) prompt.styleRef = swap(prompt.styleRef)
      prompt.referenceRefs = prompt.referenceRefs.map(swap)
    }
    if (promptsTouched.length) await promptRepo.save(promptsTouched)

    const assets = await assetRepo.findBy({ projectId })
    const assetsTouched = assets.filter((a) => a.objectRef?.startsWith(`${fromKey}:`))
    for (const asset of assetsTouched) {
      if (asset.objectRef) asset.objectRef = swap(asset.objectRef)
    }
    if (assetsTouched.length) await assetRepo.save(assetsTouched)

    // Other types may point their `ref` fields at this one.
    const others = await typeRepo.findBy({ projectId })
    for (const other of others) {
      if (!other.fields.some((f) => f.refTypes?.includes(fromKey))) continue
      other.fields = other.fields.map((f) =>
        f.refTypes?.includes(fromKey)
          ? { ...f, refTypes: f.refTypes.map((t) => (t === fromKey ? toKey : t)) }
          : f,
      )
      await typeRepo.save(other)
    }

    // Scopes name type keys. Missing this is how a rename silently revokes
    // everyone's permission to write the thing they just renamed.
    const roles = await roleRepo.findBy({ projectId })
    const rolesTouched = roles.filter((r) => r.scope.write.includes(fromKey) || r.scope.read.includes(fromKey))
    for (const role of rolesTouched) {
      role.scope = {
        ...role.scope,
        write: role.scope.write.map((w) => (w === fromKey ? toKey : w)),
        read: role.scope.read.map((r) => (r === fromKey ? toKey : r)),
      }
      role.updatedAt = nowIso()
    }
    if (rolesTouched.length) await roleRepo.save(rolesTouched)

    type.key = toKey
    type.updatedAt = nowIso()
    await typeRepo.save(type)
  })

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'type.rename',
    target: `type:${toKey}`,
    detail: { from: fromKey, to: toKey, objects: objectCount, links: linkCount, cards: cardCount },
  })

  return { objects: objectCount, links: linkCount, cards: cardCount }
}

/**
 * Refused while objects exist, for the same reason deleting an object refuses
 * while backlinks exist: silently orphaning a hundred pages is worse than a
 * refused command that tells you there are a hundred pages.
 */
export async function deleteType(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
): Promise<{ deleted: true }> {
  const type = await getType(ctx, projectId, key)
  const objects = await ctx.objects.countBy({ projectId, typeKey: key })
  if (objects > 0) {
    throw conflict(`${objects} ${objects === 1 ? 'object uses' : 'objects use'} this type`, {
      objects,
      key,
      hint: 'delete or re-type those first',
    })
  }

  await ctx.types.delete({ projectId, id: type.id })
  await applyWriteRoles(ctx, projectId, key, [])
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'type.delete',
    target: `type:${key}`,
    detail: { label: type.label },
  })
  return { deleted: true }
}

// ---- field values ---------------------------------------------------------

const isBlank = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

const emptyFor = (t: TypeField['type']): unknown =>
  t === 'reflist' || t === 'multiselect' || t === 'list' ? [] : ''

/**
 * Coerce and check an object's field values against its type.
 *
 * v0.1 stored whatever arrived. That is fine until an agent writes
 * `disposition: "quite cross"` into a select that declares three options, and
 * every downstream consumer — the exporter, the balance pass, the filter — has
 * to decide what to do about it individually. Refusing at the write path means
 * exactly one place has to have an opinion.
 */
export async function validateFieldValues(
  ctx: Ctx,
  projectId: string,
  type: ObjectType,
  incoming: Record<string, unknown>,
  existing: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { ...existing }

  for (const field of type.fields) {
    if (!(field.key in incoming)) continue
    const value = incoming[field.key]

    if (isBlank(value)) {
      out[field.key] = emptyFor(field.type)
      continue
    }

    switch (field.type) {
      case 'number': {
        const n = Number(value)
        if (!Number.isFinite(n)) {
          throw badRequest(`"${field.label}" must be a number`, { field: field.key, value })
        }
        out[field.key] = n
        break
      }
      case 'boolean':
        out[field.key] = value === true || value === 'true' || value === 1
        break
      case 'select': {
        const s = String(value)
        if (field.options && !field.options.includes(s)) {
          throw badRequest(`"${s}" is not an option for "${field.label}"`, {
            field: field.key,
            options: field.options,
          })
        }
        out[field.key] = s
        break
      }
      case 'multiselect': {
        const list = (Array.isArray(value) ? value : [value]).map(String)
        for (const item of list) {
          if (field.options && !field.options.includes(item)) {
            throw badRequest(`"${item}" is not an option for "${field.label}"`, {
              field: field.key,
              options: field.options,
            })
          }
        }
        out[field.key] = list
        break
      }
      case 'list':
        out[field.key] = (Array.isArray(value) ? value : String(value).split(','))
          .map((v) => String(v).trim())
          .filter(Boolean)
        break
      case 'ref':
      case 'reflist': {
        const list = (Array.isArray(value) ? value : [value])
          .map((v) => String(v).trim())
          .filter(Boolean)
        await assertRefsAllowed(ctx, projectId, field, list)
        out[field.key] = field.type === 'ref' ? (list[0] ?? '') : list
        break
      }
      case 'url': {
        const s = String(value).trim()
        if (!/^https?:\/\//i.test(s)) {
          throw badRequest(`"${field.label}" must be an http(s) URL`, { field: field.key })
        }
        out[field.key] = s
        break
      }
      case 'date': {
        const s = String(value).trim()
        if (Number.isNaN(Date.parse(s))) {
          throw badRequest(`"${field.label}" is not a date`, { field: field.key, value })
        }
        out[field.key] = s
        break
      }
      case 'color': {
        const s = String(value).trim()
        if (!/^#[0-9a-f]{3,8}$/i.test(s)) {
          throw badRequest(`"${field.label}" must be a hex colour`, { field: field.key })
        }
        out[field.key] = s
        break
      }
      case 'image': {
        const s = String(value).trim()
        const parsed = parseRef(s)
        if (!parsed || parsed.entity !== 'asset') {
          throw badRequest(`"${field.label}" must be an asset ref like asset:my-picture`, {
            field: field.key,
          })
        }
        out[field.key] = parsed.raw
        break
      }
      default:
        out[field.key] = String(value)
    }
  }

  // Required is checked against the MERGED result, not the patch, so a partial
  // update that does not mention a required field is not an error.
  for (const field of type.fields) {
    if (field.required && isBlank(out[field.key])) {
      throw badRequest(`"${field.label}" is required`, { field: field.key })
    }
  }

  return out
}

async function assertRefsAllowed(
  ctx: Ctx,
  projectId: string,
  field: TypeField,
  refs: string[],
): Promise<void> {
  for (const ref of refs) {
    const parsed = parseRef(ref)
    if (!parsed) throw badRequest(`"${ref}" is not a valid reference`, { field: field.key })
    if (parsed.entity !== 'object') {
      throw badRequest(`"${field.label}" points at objects, not ${parsed.entity}s`, {
        field: field.key,
        ref,
      })
    }
    if (field.refTypes?.length && !field.refTypes.includes(parsed.scheme)) {
      throw badRequest(`"${field.label}" cannot point at a ${parsed.scheme}`, {
        field: field.key,
        allowed: field.refTypes,
      })
    }
    if (!(await ctx.objects.findOneBy({ projectId, ref }))) {
      throw badRequest(`"${ref}" does not exist`, { field: field.key, ref })
    }
  }
}

/**
 * Render a type's body template for a new object.
 *
 * `{{title}}`, `{{date}}` and `{{field.key}}` interpolate; an unknown
 * placeholder is left visible rather than silently blanked, because a template
 * with a typo in it should look wrong on the page where an author will notice.
 */
export function renderBodyTemplate(
  template: string,
  vars: { title: string; fields: Record<string, unknown> },
): string {
  if (!template.trim()) return ''
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (whole, path: string) => {
    if (path === 'title') return vars.title
    if (path === 'date') return new Date().toISOString().slice(0, 10)
    if (path.startsWith('field.')) {
      const value = vars.fields[path.slice(6)]
      if (value === undefined || value === null || value === '') return ''
      return Array.isArray(value) ? value.join(', ') : String(value)
    }
    return whole
  })
}
