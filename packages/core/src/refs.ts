import { In } from 'typeorm'
import { slugify, type GameObject } from '@starframe/db'
import type { Ctx } from './context.js'

/**
 * THE ADDRESS SPACE.
 *
 * v0.1 had exactly one addressable thing: an object. Cards had an integer,
 * prompts and assets had opaque ids, and types only existed as template output.
 * Every symptom followed from that — you cannot link a card that has no name,
 * you cannot search across "things" when there is no shared notion of a thing,
 * and you cannot put a picture in prose when a picture cannot be named.
 *
 * So there is one grammar, and everything answers to it:
 *
 *     card:412                    a card          (shorthand: #412)
 *     asset:aldric-portrait       an image
 *     prompt:aldric-concept       a composed generation prompt
 *     type:character              a type's schema page
 *     role:art-director           a role
 *     character:main/aldric       an object       (unchanged from v0.1)
 *
 * Object refs are untouched, which is the point: this is additive, and no link
 * anyone has already written stops resolving. The reserved schemes are refused
 * as type keys so the two namespaces can never collide.
 */

export type RefEntity = 'object' | 'card' | 'asset' | 'prompt' | 'type' | 'role'

/** Type keys may not take these, because a type called `card` is an ambiguity. */
export const RESERVED_SCHEMES = [
  'card',
  'asset',
  'prompt',
  'type',
  'role',
  'object',
  'project',
  'link',
  'relation',
  'search',
] as const

const ENTITY_BY_SCHEME: Record<string, RefEntity> = {
  card: 'card',
  asset: 'asset',
  prompt: 'prompt',
  type: 'type',
  role: 'role',
}

export interface ParsedRef {
  raw: string
  entity: RefEntity
  scheme: string
  /** Everything after the colon: `412`, `aldric-portrait`, `main/aldric`. */
  rest: string
}

export const isReservedScheme = (scheme: string): boolean =>
  (RESERVED_SCHEMES as readonly string[]).includes(scheme)

/**
 * `#412` → `card:412`. Everything else passes through trimmed.
 *
 * GitHub taught everyone that `#412` means "that issue", and a framework whose
 * board is its issue tracker should not make people learn a second spelling.
 */
export function normalizeRef(raw: string): string {
  const trimmed = raw.trim()
  const hash = /^#(\d+)$/.exec(trimmed)
  return hash ? `card:${hash[1]}` : trimmed
}

export function parseRef(raw: string): ParsedRef | null {
  const ref = normalizeRef(raw)
  const colon = ref.indexOf(':')
  if (colon <= 0 || colon === ref.length - 1) return null

  const scheme = ref.slice(0, colon)
  const rest = ref.slice(colon + 1)
  if (!/^[a-z][a-z0-9-]*$/.test(scheme)) return null

  // A reserved scheme addresses that entity. Anything else is a type key, and
  // therefore an object — which is why adding a type never needs a code change.
  const entity = ENTITY_BY_SCHEME[scheme] ?? 'object'
  if (entity === 'card' && !/^\d+$/.test(rest)) return null
  return { raw: ref, entity, scheme, rest }
}

/** Which studio surface opens this ref. */
export type Surface = 'wiki' | 'board' | 'art' | 'schema' | 'roles'

const SURFACES: Record<RefEntity, Surface> = {
  object: 'wiki',
  card: 'board',
  asset: 'art',
  prompt: 'art',
  type: 'schema',
  role: 'roles',
}

export interface ResolvedRef {
  ref: string
  entity: RefEntity
  exists: boolean
  title: string
  /** The type label, the column, the role — whatever names the thing's category. */
  subtitle: string
  glyph: string
  typeKey: string | null
  surface: Surface
  /** A servable image URL when the thing has a picture. Drives hover previews. */
  thumb: string | null
  tombstoned: boolean
}

const missing = (ref: string, entity: RefEntity): ResolvedRef => ({
  ref,
  entity,
  exists: false,
  title: ref,
  subtitle: 'does not exist yet',
  glyph: '?',
  typeKey: null,
  surface: SURFACES[entity],
  thumb: null,
  tombstoned: false,
})

export const assetUrl = (projectId: string, assetId: string): string =>
  `/api/projects/${projectId}/assets/${assetId}/raw`

/**
 * Resolve many refs in a fixed number of queries.
 *
 * Batched deliberately: the wiki renders a page whose prose may hold fifty
 * links, and a resolver that costs one query per link turns a paragraph into a
 * thundering herd. Everything that resolves refs goes through here.
 */
export async function resolveRefs(
  ctx: Ctx,
  projectId: string,
  rawRefs: string[],
): Promise<ResolvedRef[]> {
  const parsed = rawRefs.map((raw) => ({ raw: normalizeRef(raw), parsed: parseRef(raw) }))
  const bucket = (entity: RefEntity): string[] =>
    parsed.filter((p) => p.parsed?.entity === entity).map((p) => p.parsed!.rest)

  const objectRefs = parsed.filter((p) => p.parsed?.entity === 'object').map((p) => p.raw)
  const cardNumbers = bucket('card').map(Number)
  const assetSlugs = bucket('asset')
  const promptSlugs = bucket('prompt')
  const typeKeys = bucket('type')
  const roleKeys = bucket('role')

  const [objects, cards, assets, prompts, types, roles, allTypes] = await Promise.all([
    objectRefs.length
      ? ctx.objects.findBy({ projectId, ref: In(objectRefs) })
      : ([] as GameObject[]),
    cardNumbers.length ? ctx.cards.findBy({ projectId, number: In(cardNumbers) }) : [],
    assetSlugs.length ? ctx.assets.findBy({ projectId, slug: In(assetSlugs) }) : [],
    promptSlugs.length ? ctx.prompts.findBy({ projectId, slug: In(promptSlugs) }) : [],
    typeKeys.length ? ctx.types.findBy({ projectId, key: In(typeKeys) }) : [],
    roleKeys.length ? ctx.roles.findBy({ projectId, key: In(roleKeys) }) : [],
    objectRefs.length ? ctx.types.findBy({ projectId }) : [],
  ])

  // An alias is a ref that used to be real. Resolving it is the promise the
  // rename path makes — a link written last month must not rot because someone
  // retitled a page this morning.
  const found = new Set(objects.map((o) => o.ref))
  const unmatched = objectRefs.filter((r) => !found.has(r))
  if (unmatched.length) {
    const candidates = await ctx.objects.findBy({ projectId })
    for (const want of unmatched) {
      const hit = candidates.find((o) => o.aliases.includes(want))
      if (hit) objects.push({ ...hit, ref: want } as typeof hit)
    }
  }

  // Cover art makes a hover preview show the thing rather than describe it.
  const coverByRef = new Map<string, string>()
  if (objects.length) {
    const art = await ctx.assets.findBy({ projectId, objectRef: In(objects.map((o) => o.ref)) })
    for (const a of [...art].sort((x, y) => x.position - y.position)) {
      if (a.objectRef && !coverByRef.has(a.objectRef)) coverByRef.set(a.objectRef, a.id)
    }
    for (const o of objects) if (o.coverAssetId) coverByRef.set(o.ref, o.coverAssetId)
  }

  const typeByKey = new Map(allTypes.map((t) => [t.key, t]))
  const objectByRef = new Map(objects.map((o) => [o.ref, o]))
  const cardByNumber = new Map(cards.map((c) => [String(c.number), c]))
  const assetBySlug = new Map(assets.map((a) => [a.slug, a]))
  const promptBySlug = new Map(prompts.map((p) => [p.slug, p]))
  const typeByRefKey = new Map(types.map((t) => [t.key, t]))
  const roleByKey = new Map(roles.map((r) => [r.key, r]))

  return parsed.map(({ raw, parsed: p }): ResolvedRef => {
    if (!p) return missing(raw, 'object')
    const surface = SURFACES[p.entity]

    switch (p.entity) {
      case 'object': {
        const object = objectByRef.get(raw)
        if (!object) return missing(raw, 'object')
        const type = typeByKey.get(object.typeKey)
        const cover = coverByRef.get(object.ref)
        return {
          ref: raw,
          entity: 'object',
          exists: true,
          title: object.title,
          subtitle: type?.label ?? object.typeKey,
          glyph: type?.glyph ?? '◆',
          typeKey: object.typeKey,
          surface,
          thumb: cover ? assetUrl(projectId, cover) : null,
          tombstoned: object.tombstoned === 1,
        }
      }
      case 'card': {
        const card = cardByNumber.get(p.rest)
        if (!card) return missing(raw, 'card')
        return {
          ref: raw,
          entity: 'card',
          exists: true,
          title: card.title,
          subtitle: `#${card.number} · ${card.columnKey}`,
          glyph: '▦',
          typeKey: null,
          surface,
          thumb: null,
          tombstoned: false,
        }
      }
      case 'asset': {
        const asset = assetBySlug.get(p.rest)
        if (!asset) return missing(raw, 'asset')
        return {
          ref: raw,
          entity: 'asset',
          exists: true,
          title: asset.title,
          subtitle: asset.category,
          glyph: '▣',
          typeKey: null,
          surface,
          thumb: assetUrl(projectId, asset.id),
          tombstoned: false,
        }
      }
      case 'prompt': {
        const prompt = promptBySlug.get(p.rest)
        if (!prompt) return missing(raw, 'prompt')
        return {
          ref: raw,
          entity: 'prompt',
          exists: true,
          title: prompt.title,
          subtitle: `prompt · ${prompt.status}`,
          glyph: '◐',
          typeKey: null,
          surface,
          thumb: null,
          tombstoned: false,
        }
      }
      case 'type': {
        const type = typeByRefKey.get(p.rest)
        if (!type) return missing(raw, 'type')
        return {
          ref: raw,
          entity: 'type',
          exists: true,
          title: type.labelPlural,
          subtitle: `type · ${type.fields.length} fields`,
          glyph: type.glyph,
          typeKey: type.key,
          surface,
          thumb: null,
          tombstoned: false,
        }
      }
      case 'role': {
        const role = roleByKey.get(p.rest)
        if (!role) return missing(raw, 'role')
        return {
          ref: raw,
          entity: 'role',
          exists: true,
          title: role.label,
          subtitle: `role · ${role.status}`,
          glyph: role.glyph,
          typeKey: null,
          surface,
          thumb: null,
          tombstoned: false,
        }
      }
    }
  })
}

// ---- extraction ----------------------------------------------------------

/** `[[ref]]`, `[[ref|label]]` and the embed form `![[ref]]`. */
const LINK_RE = /!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g
/** GitHub's card shorthand. Anchored so `#hashtag` and `#ff0000` are not refs. */
const HASH_RE = /(^|[\s([{,;:])#(\d+)\b/g

/**
 * Every ref a body mentions, deduped, in order of appearance.
 *
 * Both spellings land in the same set on purpose: an embedded picture IS a
 * mention of that picture, so backlinks and the broken-link count stay true
 * without the caller having to remember there are two syntaxes.
 */
export function extractRefs(body: string): string[] {
  const found = new Set<string>()
  for (const match of body.matchAll(LINK_RE)) {
    const ref = match[1]?.trim()
    if (ref) found.add(normalizeRef(ref))
  }
  for (const match of body.matchAll(HASH_RE)) {
    const number = match[2]
    if (number) found.add(`card:${number}`)
  }
  return [...found]
}

/**
 * `winters in [[place:main/eastmarch]]` → `winters in eastmarch`.
 *
 * Anything leaving the graph for a generator, a caption or an export goes
 * through this. Link syntax is meaningful to us and noise to an image model,
 * and shipping `[[place:main/eastmarch]]` into a prompt spends real money on a
 * literal pair of brackets.
 */
export function stripRefs(input: string): string {
  return input
    .replace(/!\[\[[^\]]+\]\]/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]|]+)\]\]/g, (_m, ref: string) => {
      const tail = ref.split('/').pop() ?? ref
      return tail.replace(/-/g, ' ')
    })
}

/** `Aldric the Grey` → a slug unique within `taken`. */
export function uniqueSlug(title: string, taken: Set<string>, fallback = 'untitled'): string {
  const base = slugify(title) || fallback
  if (!taken.has(base)) return base
  for (let n = 2; n < 500; n += 1) {
    const candidate = `${base}-${n}`
    if (!taken.has(candidate)) return candidate
  }
  return `${base}-${Math.random().toString(36).slice(2, 8)}`
}
