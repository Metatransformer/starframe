import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type RefEntity, type SearchHit } from './api.js'
import { refHref } from './refs.js'

/**
 * ⌘K — search across the whole address space.
 *
 * One box for every kind of thing, because the user's question is "where is
 * that?" and not "which module owns it?". Filters exist, but nothing is
 * filtered by default: needing to pick a category before searching is the
 * failure mode this replaces.
 */

const FILTERS: Array<{ key: RefEntity | 'all'; label: string }> = [
  { key: 'all', label: 'Everything' },
  { key: 'object', label: 'Pages' },
  { key: 'card', label: 'Cards' },
  { key: 'asset', label: 'Art' },
  { key: 'prompt', label: 'Prompts' },
  { key: 'type', label: 'Types' },
]

export function Palette({ pid }: { pid: string }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<RefEntity | 'all'>('all')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault()
        setOpen((v) => !v)
      }
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (open) window.requestAnimationFrame(() => input.current?.focus())
    else {
      setQuery('')
      setHits([])
      setCursor(0)
    }
  }, [open])

  useEffect(() => {
    if (!open || !query.trim()) {
      setHits([])
      return
    }
    let live = true
    setBusy(true)
    const t = window.setTimeout(() => {
      api
        .search(pid, query, { limit: 24, entities: filter === 'all' ? undefined : [filter] })
        .then((r) => {
          if (!live) return
          setHits(r)
          setCursor(0)
        })
        .catch(() => live && setHits([]))
        .finally(() => live && setBusy(false))
    }, 90)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [pid, query, filter, open])

  const go = useCallback(
    (hit: SearchHit) => {
      navigate(
        refHref(pid, {
          ref: hit.ref,
          entity: hit.entity,
          exists: true,
          title: hit.title,
          subtitle: hit.subtitle,
          glyph: hit.glyph,
          typeKey: null,
          surface:
            hit.entity === 'object'
              ? 'wiki'
              : hit.entity === 'card'
                ? 'board'
                : hit.entity === 'type'
                  ? 'schema'
                  : hit.entity === 'role'
                    ? 'roles'
                    : 'art',
          thumb: hit.thumb,
          tombstoned: false,
        }),
      )
      setOpen(false)
    },
    [navigate, pid],
  )

  if (!open) {
    return (
      <button className="ghost palette-hint" onClick={() => setOpen(true)} title="Search  ⌘K">
        Search <kbd>⌘K</kbd>
      </button>
    )
  }

  return (
    <div className="scrim" onClick={() => setOpen(false)}>
      <div className="palette arrive" onClick={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="palette-input"
          value={query}
          placeholder="Search pages, cards, art, prompts, types…  or paste a ref"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setCursor((c) => Math.min(c + 1, hits.length - 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setCursor((c) => Math.max(c - 1, 0))
            }
            if (e.key === 'Enter' && hits[cursor]) {
              e.preventDefault()
              go(hits[cursor]!)
            }
          }}
        />

        <div className="palette-filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={`pill ${filter === f.key ? 'on' : ''}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="palette-results">
          {!query.trim() && (
            <div className="menu-empty dim">
              Type to search everything. <code>#412</code> jumps to a card,{' '}
              <code>character:main/aldric</code> to a page.
            </div>
          )}
          {query.trim() && hits.length === 0 && !busy && (
            <div className="menu-empty dim">Nothing matches “{query}”.</div>
          )}
          {hits.map((hit, i) => (
            <button
              key={hit.ref}
              className={`palette-hit ${i === cursor ? 'on' : ''}`}
              onMouseEnter={() => setCursor(i)}
              onClick={() => go(hit)}
            >
              {hit.thumb ? (
                <img className="hit-thumb" src={hit.thumb} alt="" />
              ) : (
                <span className="hit-glyph">{hit.glyph}</span>
              )}
              <span className="hit-text">
                <span className="hit-title">{hit.title}</span>
                {hit.snippet && <span className="hit-snippet dim">{hit.snippet}</span>}
              </span>
              <span className="hit-meta muted mono">{hit.subtitle}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
