import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Marked } from 'marked'
import { api, type ResolvedRef, type Surface } from './api.js'

/**
 * THE REFERENCE LAYER.
 *
 * One address space, one chip, one preview. Every surface renders a reference
 * the same way — a card citing a character looks and behaves exactly like a
 * page citing one — which is the entire point of having given everything a ref
 * in the first place.
 */

const SURFACE_PATH: Record<Surface, string> = {
  wiki: 'wiki',
  board: 'board',
  art: 'art',
  schema: 'schema',
  roles: 'roles',
}

/** Where clicking a ref goes. Refs travel as a query param, never a path segment. */
export function refHref(projectId: string, ref: ResolvedRef): string {
  const base = `/p/${projectId}/${SURFACE_PATH[ref.surface]}`
  if (ref.surface === 'schema') return `${base}?type=${encodeURIComponent(ref.ref.split(':')[1] ?? '')}`
  if (ref.surface === 'roles') return base
  return `${base}?ref=${encodeURIComponent(ref.ref)}`
}

interface RefStore {
  projectId: string
  get: (ref: string) => ResolvedRef | undefined
  /** Ask for a ref; resolution is batched across every caller in one tick. */
  want: (ref: string) => void
  invalidate: () => void
}

const RefContext = createContext<RefStore | null>(null)

/**
 * Resolution is batched on a microtask.
 *
 * A page with fifty links mounts fifty chips in one render pass. Resolving each
 * on mount is fifty requests for one paragraph; collecting them and asking once
 * is the difference between a wiki that feels instant and one that thrashes.
 */
export function RefProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const [cache, setCache] = useState<Map<string, ResolvedRef>>(new Map())
  const pending = useRef<Set<string>>(new Set())
  const asked = useRef<Set<string>>(new Set())
  const timer = useRef<number | null>(null)

  useEffect(() => {
    setCache(new Map())
    asked.current = new Set()
    pending.current = new Set()
  }, [projectId])

  const flush = useCallback(() => {
    timer.current = null
    const refs = [...pending.current]
    pending.current = new Set()
    if (refs.length === 0) return
    api
      .resolve(projectId, refs)
      .then((resolved) => {
        setCache((prev) => {
          const next = new Map(prev)
          for (const r of resolved) next.set(r.ref, r)
          return next
        })
      })
      .catch(() => {
        // A failed batch un-asks its refs so a later render can retry rather
        // than showing a permanently unresolved chip.
        for (const r of refs) asked.current.delete(r)
      })
  }, [projectId])

  const want = useCallback(
    (ref: string) => {
      if (!ref || asked.current.has(ref)) return
      asked.current.add(ref)
      pending.current.add(ref)
      if (timer.current === null) timer.current = window.setTimeout(flush, 0)
    },
    [flush],
  )

  const value = useMemo<RefStore>(
    () => ({
      projectId,
      get: (ref) => cache.get(ref),
      want,
      invalidate: () => {
        asked.current = new Set()
        setCache(new Map())
      },
    }),
    [projectId, cache, want],
  )

  return <RefContext.Provider value={value}>{children}</RefContext.Provider>
}

export function useRefs(): RefStore {
  const ctx = useContext(RefContext)
  if (!ctx) throw new Error('useRefs outside RefProvider')
  return ctx
}

export function useResolved(ref: string): ResolvedRef | undefined {
  const store = useRefs()
  useEffect(() => {
    store.want(ref)
  }, [store, ref])
  return store.get(ref)
}

/**
 * A reference, rendered.
 *
 * A ref that does not resolve is shown as a broken chip rather than hidden. In
 * a wiki, a red link is a to-do — the thing someone meant to write — and hiding
 * it is how a world model quietly stops matching the world.
 */
export function RefChip({
  refId,
  label,
  onRemove,
}: {
  refId: string
  label?: string
  onRemove?: () => void
}) {
  const store = useRefs()
  const resolved = useResolved(refId)
  const [preview, setPreview] = useState(false)

  if (!resolved) {
    return (
      <span className="ref-chip" data-state="loading">
        <span className="text">{label ?? refId}</span>
      </span>
    )
  }
  if (!resolved.exists) {
    return (
      <span className="ref-chip" data-state="broken" title={`${refId} does not exist yet`}>
        <span className="glyph">?</span>
        <span className="text">{label ?? refId}</span>
      </span>
    )
  }

  return (
    <span
      className="relative inline-flex min-w-0 max-w-full items-center gap-0.5"
      onMouseEnter={() => setPreview(true)}
      onMouseLeave={() => setPreview(false)}
    >
      <Link
        className="ref-chip"
        data-state={resolved.tombstoned ? 'tombstoned' : undefined}
        to={refHref(store.projectId, resolved)}
      >
        <span className="glyph">{resolved.glyph}</span>
        <span className="text">{label ?? resolved.title}</span>
      </Link>
      {onRemove && (
        <button
          type="button"
          className="text-subtle-foreground hover:text-destructive shrink-0 px-0.5 text-xs leading-none"
          onClick={onRemove}
          title="remove"
        >
          ×
        </button>
      )}
      {preview && <RefPreview resolved={resolved} />}
    </span>
  )
}

/** The hover card. Shows the thing rather than describing it, when there is art. */
function RefPreview({ resolved }: { resolved: ResolvedRef }) {
  return (
    <span className="bg-popover border-border arrive pointer-events-none absolute bottom-full left-0 z-50 mb-1.5 flex w-[260px] flex-col gap-1.5 rounded-md border p-2.5 shadow-lg">
      {resolved.thumb && (
        <img src={resolved.thumb} alt="" className="art-mat block h-[130px] w-full object-contain" />
      )}
      <strong className="text-[13px] leading-tight font-medium">
        {resolved.glyph} {resolved.title}
      </strong>
      {resolved.subtitle && (
        <span className="text-muted-foreground text-xs leading-snug">{resolved.subtitle}</span>
      )}
      <code className="text-subtle-foreground font-mono text-[11px]">{resolved.ref}</code>
    </span>
  )
}

// ---- markdown ---------------------------------------------------------------

/** Every reference a body mentions: `[[ref]]`, `![[asset]]`, `#412`. */
const REF_PATTERN = /!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|(?<![\w`#])#(\d{1,6})\b/g

export function extractRefs(source: string): string[] {
  const out = new Set<string>()
  for (const m of source.matchAll(REF_PATTERN)) {
    out.add(m[3] ? `card:${m[3]}` : normalizeRef((m[1] ?? '').trim()))
  }
  return [...out]
}

export const normalizeRef = (raw: string): string =>
  /^#\d+$/.test(raw.trim()) ? `card:${raw.trim().slice(1)}` : raw.trim()

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A marked extension that turns references into chips at parse time.
 *
 * Doing it inside marked rather than by splitting the source first is what lets
 * a ref sit mid-sentence, inside a list item, or in a table cell without
 * breaking the block structure around it — and it means fenced code blocks are
 * left completely alone, so `[[this]]` in a code sample stays literal.
 */
function refExtension(resolve: (ref: string) => ResolvedRef | undefined, projectId: string) {
  return {
    name: 'gsRef',
    level: 'inline' as const,
    start: (src: string) => {
      const a = src.indexOf('[[')
      const b = src.search(/(?<![\w`#])#\d/)
      const hits = [a, b].filter((i) => i >= 0)
      return hits.length ? Math.min(...hits) : undefined
    },
    tokenizer(src: string) {
      const m = /^!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|^(?<![\w`#])#(\d{1,6})\b/.exec(src)
      if (!m) return undefined
      return {
        type: 'gsRef',
        raw: m[0],
        ref: m[3] ? `card:${m[3]}` : (m[1] ?? '').trim(),
        label: m[2]?.trim() ?? '',
        embed: m[0].startsWith('!'),
      }
    },
    renderer(token: { ref: string; label: string; embed: boolean }) {
      const resolved = resolve(token.ref)
      const broken = (text: string, title = '') =>
        `<span class="ref-chip" data-state="broken"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="glyph">?</span><span class="text">${escapeHtml(text)}</span></span>`
      if (!resolved || !resolved.exists) {
        return broken(token.label || token.ref, `${token.ref} does not exist yet`)
      }
      const href = refHref(projectId, resolved)
      if (token.embed) {
        return resolved.thumb
          ? `<figure class="ref-embed"><a href="${href}" data-ref="${escapeHtml(resolved.ref)}"><img src="${resolved.thumb}" alt="${escapeHtml(resolved.title)}" /></a><figcaption>${escapeHtml(token.label || resolved.title)}</figcaption></figure>`
          : broken(`${resolved.title} has no image`)
      }
      return `<a class="ref-chip"${resolved.tombstoned ? ' data-state="tombstoned"' : ''} href="${href}" data-ref="${escapeHtml(resolved.ref)}"><span class="glyph">${escapeHtml(resolved.glyph)}</span><span class="text">${escapeHtml(token.label || resolved.title)}</span></a>`
    },
  }
}

/**
 * Render a body: real markdown, live references.
 *
 * The body stays plain markdown on disk — an agent can emit it, a diff can show
 * it, and `git log` reads as prose. Every reference in it is resolved in ONE
 * request before the first paint, so a page with fifty links costs one round
 * trip rather than fifty.
 */
export function Markdown({ source, projectId }: { source: string; projectId: string }) {
  const store = useRefs()
  const navigate = useNavigate()
  const [ready, setReady] = useState(false)
  const refs = useMemo(() => extractRefs(source), [source])

  useEffect(() => {
    if (refs.length === 0) {
      setReady(true)
      return
    }
    setReady(false)
    let live = true
    api
      .resolve(store.projectId, refs)
      .then((resolved) => {
        if (!live) return
        for (const r of resolved) prime(r)
        setReady(true)
      })
      .catch(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [refs, store.projectId])

  const html = useMemo(() => {
    if (!ready) return ''
    const marked = new Marked({ gfm: true, breaks: true })
    marked.use({ extensions: [refExtension((r) => primed.get(r), projectId)] })
    return marked.parse(source, { async: false })
  }, [source, projectId, ready])

  /**
   * Chips are anchors, so a click would reload the app. Delegation keeps the
   * router in charge without mounting a React component per link.
   */
  const onClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const anchor = (event.target as HTMLElement).closest('a[data-ref]')
      if (!anchor) return
      event.preventDefault()
      navigate(anchor.getAttribute('href') ?? '')
    },
    [navigate],
  )

  if (!ready) return <div className="prose-node text-muted-foreground">…</div>
  return (
    <div className="prose-node" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
  )
}

/**
 * Resolutions used by the markdown renderer.
 *
 * Module-scoped rather than in the provider because `marked.parse` is
 * synchronous and cannot await: the data has to already be there by the time
 * the renderer callback runs.
 */
const primed = new Map<string, ResolvedRef>()
const prime = (r: ResolvedRef): void => {
  primed.set(r.ref, r)
}
export const forgetResolved = (): void => primed.clear()
