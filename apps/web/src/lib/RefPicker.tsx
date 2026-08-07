import { useEffect, useRef, useState } from 'react'
import { api, type SearchHit } from './api.js'
import { RefChip } from './refs.js'
import { Input } from '@/components/ui/input'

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
  /** The pending dismissal from `onBlur`, cancelled if focus comes back. */
  const dismiss = useRef<number | null>(null)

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
    <div className="flex flex-col gap-1.5" ref={box}>
      {current.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {current.map((ref) => (
            <RefChip key={ref} refId={ref} onRemove={() => remove(ref)} />
          ))}
        </div>
      )}
      {(many || current.length === 0) && (
        <div className="relative">
          <Input
            size="sm"
            value={query}
            placeholder={typeKeys?.length ? `Search ${typeKeys.join(' / ')}…` : 'Search pages…'}
            onFocus={() => {
              // A refocus has to cancel the pending dismissal below, or a timer
              // nobody cancelled closes the menu the user just came back to.
              if (dismiss.current !== null) window.clearTimeout(dismiss.current)
              dismiss.current = null
              setOpen(true)
            }}
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
            }}
            // A click on a result blurs the input before it fires, so dismissal
            // waits long enough for `onMouseDown` to land.
            onBlur={() => {
              dismiss.current = window.setTimeout(() => {
                dismiss.current = null
                setOpen(false)
              }, 140)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) {
                e.preventDefault()
                add(hits[0].ref)
              }
            }}
          />
          {open && hits.length > 0 && (
            <div className="pop-menu arrive top-full left-0 mt-1 w-full min-w-[260px]">
              {hits.map((hit) => (
                <button
                  key={hit.ref}
                  type="button"
                  className="pop-item hover:bg-accent"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    add(hit.ref)
                  }}
                >
                  <span className="glyph">{hit.glyph}</span>
                  <span className="label">{hit.title}</span>
                  <span className="meta">{hit.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
