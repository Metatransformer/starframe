import { useEffect, useRef, useState } from 'react'
import { api, type SearchHit } from './api.js'
import { RefChip } from './refs.js'

/**
 * Pick a reference by searching, never by typing one.
 *
 * A `ref` field holds an address, and an address a human can mistype is an
 * address that will eventually be wrong. Searching for the thing and storing
 * its ref is the only input method that cannot produce a broken pointer.
 *
 * When the field declares `refTypes`, the search is restricted to them, so a
 * "Member of" field on a character offers factions and nothing else.
 */
export function RefPicker({
  pid,
  value,
  many,
  typeKeys,
  onChange,
}: {
  pid: string
  value: unknown
  many: boolean
  typeKeys?: string[]
  onChange: (next: unknown) => void
}) {
  const current = many
    ? (Array.isArray(value) ? value : value ? [value] : []).map(String)
    : value
      ? [String(value)]
      : []

  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open || !query.trim()) {
      setHits([])
      return
    }
    let live = true
    const t = window.setTimeout(() => {
      api
        .search(pid, query, { limit: 8, entities: ['object'], types: typeKeys })
        .then((r) => live && setHits(r.filter((h) => !current.includes(h.ref))))
        .catch(() => live && setHits([]))
    }, 90)
    return () => {
      live = false
      window.clearTimeout(t)
    }
    // `current` is derived from props each render; including it would refetch
    // on every keystroke of the parent form rather than on query changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, query, open, typeKeys?.join(',')])

  const add = (ref: string) => {
    onChange(many ? [...current, ref] : ref)
    setQuery('')
    setHits([])
    setOpen(false)
  }

  const remove = (ref: string) => {
    onChange(many ? current.filter((r) => r !== ref) : '')
  }

  return (
    <div className="ref-picker" ref={box}>
      {current.length > 0 && (
        <div className="chips">
          {current.map((ref) => (
            <RefChip key={ref} refId={ref} onRemove={() => remove(ref)} />
          ))}
        </div>
      )}
      {(many || current.length === 0) && (
        <div className="ref-picker-input">
          <input
            value={query}
            placeholder={typeKeys?.length ? `Search ${typeKeys.join(' / ')}…` : 'Search pages…'}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
            }}
            onBlur={() => window.setTimeout(() => setOpen(false), 140)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) {
                e.preventDefault()
                add(hits[0].ref)
              }
            }}
          />
          {open && hits.length > 0 && (
            <div className="menu arrive">
              {hits.map((hit) => (
                <button
                  key={hit.ref}
                  className="menu-item"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    add(hit.ref)
                  }}
                >
                  <span className="menu-glyph">{hit.glyph}</span>
                  <span className="menu-label">{hit.title}</span>
                  <span className="muted mono">{hit.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
