import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { api, type RefEntity, type SearchHit } from './api.js'
import { refHref } from './refs.js'
import { Button } from '@/components/ui/button'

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
      <Button
        variant="outline"
        size="sm"
        className="text-muted-foreground gap-2 font-normal"
        onClick={() => setOpen(true)}
      >
        <Search className="size-3.5" />
        Search
        <kbd className="bg-muted text-subtle-foreground rounded-sm px-1 font-mono text-[11px]">
          ⌘K
        </kbd>
      </Button>
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/60 pt-[12vh]"
      onClick={() => setOpen(false)}
    >
      <div
        className="bg-popover border-border arrive flex h-fit max-h-[70vh] w-[min(640px,92vw)] flex-col overflow-hidden rounded-lg border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          className="border-border placeholder:text-subtle-foreground h-11 border-b bg-transparent px-3.5 text-[14px] outline-none"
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

        <div className="border-border flex shrink-0 gap-1 border-b px-2 py-1.5">
          {FILTERS.map((f) => (
            <Button
              key={f.key}
              variant="ghost"
              size="xs"
              data-active={filter === f.key || undefined}
              className="text-muted-foreground data-[active]:bg-accent data-[active]:text-foreground font-normal"
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {!query.trim() && (
            <p className="text-muted-foreground m-0 px-3 py-6 text-[13px]">
              Type to search everything.{' '}
              <code className="bg-muted rounded-sm px-1 font-mono text-xs">#412</code> jumps to a
              card,{' '}
              <code className="bg-muted rounded-sm px-1 font-mono text-xs">
                character:main/aldric
              </code>{' '}
              to a page.
            </p>
          )}
          {query.trim() && hits.length === 0 && !busy && (
            <p className="text-muted-foreground m-0 px-3 py-6 text-[13px]">
              Nothing matches “{query}”.
            </p>
          )}
          {hits.map((hit, i) => (
            <button
              key={hit.ref}
              type="button"
              data-active={i === cursor || undefined}
              className="data-[active]:bg-accent flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left"
              onMouseEnter={() => setCursor(i)}
              onClick={() => go(hit)}
            >
              {hit.thumb ? (
                <img
                  className="art-mat size-7 shrink-0 object-cover"
                  src={hit.thumb}
                  alt=""
                />
              ) : (
                <span className="text-muted-foreground flex size-7 shrink-0 items-center justify-center text-[15px]">
                  {hit.glyph}
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px]">{hit.title}</span>
                {hit.snippet && (
                  <span className="text-muted-foreground truncate text-xs">{hit.snippet}</span>
                )}
              </span>
              <span className="text-subtle-foreground shrink-0 font-mono text-[11px]">
                {hit.subtitle}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
