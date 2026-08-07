import { Like } from 'typeorm'
import type { Ctx } from './context.js'
import { assetUrl, parseRef, resolveRefs, stripRefs, type RefEntity } from './refs.js'

/**
 * SEARCH ACROSS THE WHOLE ADDRESS SPACE.
 *
 * v0.1 searched object titles with `LIKE %q%` and nothing else — not bodies,
 * not fields, not cards, not art. That is not search, it is a filter on a list
 * you were already looking at.
 *
 * Two decisions worth defending:
 *
 * 1. Ranking is computed in TypeScript over a bounded candidate set rather than
 *    in SQL. `LIKE` cannot express "title prefix beats body mention", and the
 *    scoring that makes a palette feel instant is exactly that ordering. The
 *    candidate set is capped per entity, so the work stays bounded.
 * 2. No FTS5. The identical query has to run on Postgres, and an index that
 *    exists on only one of the two drivers makes local and cloud behave
 *    differently — which is the one bug a store abstraction may never have.
 */

export interface SearchHit {
  ref: string
  entity: RefEntity
  title: string
  subtitle: string
  glyph: string
  /** Where the match was found, with the query in context. */
  snippet: string | null
  thumb: string | null
  score: number
}

const CAP = 60

/** Exact ref beats title beats prose. A palette that ignores this feels random. */
function scoreText(query: string, title: string, ref: string, haystack: string): number {
  const q = query.toLowerCase()
  const t = title.toLowerCase()
  if (ref.toLowerCase() === q) return 1000
  if (t === q) return 900
  if (t.startsWith(q)) return 700 - Math.min(t.length - q.length, 200)
  if (ref.toLowerCase().includes(q)) return 520
  // Word-boundary hits read as "about this", mid-word hits as coincidence.
  if (new RegExp(`\\b${escapeRe(q)}`).test(t)) return 500
  if (t.includes(q)) return 380
  if (haystack.includes(q)) return 200
  return 0
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function snippetFor(haystack: string, query: string): string | null {
  const at = haystack.indexOf(query.toLowerCase())
  if (at < 0) return null
  const start = Math.max(0, at - 44)
  const end = Math.min(haystack.length, at + query.length + 64)
  return `${start > 0 ? '…' : ''}${haystack.slice(start, end).trim()}${end < haystack.length ? '…' : ''}`
}

export interface SearchOptions {
  limit?: number
  /** Restrict to these entity kinds. Empty means everything. */
  entities?: RefEntity[]
  /** Restrict object hits to these type keys. */
  typeKeys?: string[]
}

export async function search(
  ctx: Ctx,
  projectId: string,
  rawQuery: string,
  opts: SearchOptions = {},
): Promise<SearchHit[]> {
  const query = rawQuery.trim()
  if (!query) return []
  const lower = query.toLowerCase()
  const want = (e: RefEntity): boolean => !opts.entities?.length || opts.entities.includes(e)

  // Typing a whole ref should jump straight to it, even if nothing else matches.
  const direct = parseRef(query)
  const hits: SearchHit[] = []

  const [objects, cards, assets, prompts, types, roles] = await Promise.all([
    want('object')
      ? ctx.objects.find({
          where: { projectId, tombstoned: 0, searchText: Like(`%${lower}%`) },
          order: { updatedAt: 'DESC' },
          take: CAP,
        })
      : [],
    want('card') ? ctx.cards.find({ where: { projectId }, take: 400 }) : [],
    want('asset') ? ctx.assets.find({ where: { projectId }, take: 400 }) : [],
    want('prompt') ? ctx.prompts.find({ where: { projectId }, take: 400 }) : [],
    want('type') ? ctx.types.find({ where: { projectId } }) : [],
    want('role') ? ctx.roles.find({ where: { projectId } }) : [],
  ])

  const typeByKey = new Map(types.map((t) => [t.key, t]))
  const allTypes = types.length ? types : await ctx.types.find({ where: { projectId } })
  const labelFor = (key: string): { label: string; glyph: string } => {
    const t = typeByKey.get(key) ?? allTypes.find((x) => x.key === key)
    return { label: t?.label ?? key, glyph: t?.glyph ?? '◆' }
  }

  for (const object of objects) {
    if (opts.typeKeys?.length && !opts.typeKeys.includes(object.typeKey)) continue
    const score = scoreText(lower, object.title, object.ref, object.searchText)
    if (score === 0) continue
    const meta = labelFor(object.typeKey)
    hits.push({
      ref: object.ref,
      entity: 'object',
      title: object.title,
      subtitle: meta.label,
      glyph: meta.glyph,
      snippet:
        score <= 200 ? snippetFor(stripRefs(object.body).toLowerCase(), lower) : null,
      thumb: object.coverAssetId ? assetUrl(projectId, object.coverAssetId) : null,
      score,
    })
  }

  for (const card of cards) {
    const haystack = `${card.title} ${card.body}`.toLowerCase()
    // `#412` should find card 412 even though "412" is not in its text.
    const numberHit = lower === `#${card.number}` || lower === String(card.number)
    const score = numberHit ? 950 : scoreText(lower, card.title, `card:${card.number}`, haystack)
    if (score === 0) continue
    hits.push({
      ref: `card:${card.number}`,
      entity: 'card',
      title: card.title,
      subtitle: `#${card.number} · ${card.columnKey}`,
      glyph: '▦',
      snippet: score <= 200 ? snippetFor(haystack, lower) : null,
      thumb: null,
      score,
    })
  }

  for (const asset of assets) {
    const haystack = `${asset.title} ${asset.caption}`.toLowerCase()
    const score = scoreText(lower, asset.title, `asset:${asset.slug}`, haystack)
    if (score === 0) continue
    hits.push({
      ref: `asset:${asset.slug}`,
      entity: 'asset',
      title: asset.title,
      subtitle: asset.category,
      glyph: '▣',
      snippet: null,
      thumb: assetUrl(projectId, asset.id),
      score,
    })
  }

  for (const prompt of prompts) {
    const haystack = `${prompt.title} ${prompt.composed}`.toLowerCase()
    const score = scoreText(lower, prompt.title, `prompt:${prompt.slug}`, haystack)
    if (score === 0) continue
    hits.push({
      ref: `prompt:${prompt.slug}`,
      entity: 'prompt',
      title: prompt.title,
      subtitle: `prompt · ${prompt.status}`,
      glyph: '◐',
      snippet: score <= 200 ? snippetFor(haystack, lower) : null,
      thumb: null,
      score,
    })
  }

  for (const type of types) {
    const haystack = `${type.label} ${type.labelPlural} ${type.description}`.toLowerCase()
    const score = scoreText(lower, type.label, `type:${type.key}`, haystack)
    if (score === 0) continue
    hits.push({
      ref: `type:${type.key}`,
      entity: 'type',
      title: type.labelPlural,
      subtitle: `type · ${type.fields.length} fields`,
      glyph: type.glyph,
      snippet: null,
      thumb: null,
      score: score - 40,
    })
  }

  for (const role of roles) {
    const haystack = `${role.label} ${role.description}`.toLowerCase()
    const score = scoreText(lower, role.label, `role:${role.key}`, haystack)
    if (score === 0) continue
    hits.push({
      ref: `role:${role.key}`,
      entity: 'role',
      title: role.label,
      subtitle: `role · ${role.status}`,
      glyph: role.glyph,
      snippet: null,
      thumb: null,
      score: score - 60,
    })
  }

  if (direct && !hits.some((h) => h.ref === direct.raw)) {
    const [resolved] = await resolveRefs(ctx, projectId, [direct.raw])
    if (resolved?.exists) {
      hits.push({
        ref: resolved.ref,
        entity: resolved.entity,
        title: resolved.title,
        subtitle: resolved.subtitle,
        glyph: resolved.glyph,
        snippet: null,
        thumb: resolved.thumb,
        score: 1000,
      })
    }
  }

  return hits
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, opts.limit ?? 30)
}
