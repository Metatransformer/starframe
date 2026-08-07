import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bold, Code, Heading2, ImagePlus, Italic, List, Quote } from 'lucide-react'
import { api, type SearchHit } from './api.js'
import { useUi } from './ui.js'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

/**
 * THE WIKI EDITOR.
 *
 * Markdown source with rich affordances, deliberately NOT a WYSIWYG document
 * model. The body has to stay plain markdown for three reasons that all point
 * the same way: an agent must be able to emit a page, a diff must be able to
 * show what changed, and a human must be able to paste a page into a chat
 * window. A block-based editor buys inline styling and loses all three.
 *
 * What makes it feel like an editor rather than a textarea:
 *   `[[`  opens live reference autocomplete over the whole address space
 *   `/`   at the start of a line opens a block menu
 *   ⌘B ⌘I ⌘K  do what they do everywhere else
 *   drag or paste an image and it uploads and embeds itself
 */

interface Props {
  pid: string
  value: string
  onChange: (next: string) => void
  onSave?: () => void
  /** Uploaded art binds to this page, so drag-and-drop lands in its strip. */
  objectRef?: string
  placeholder?: string
  rows?: number
}

interface Menu {
  kind: 'ref' | 'slash'
  /** Index in the text where the trigger character sits. */
  at: number
  query: string
}

const BLOCKS: Array<{ label: string; hint: string; insert: string; caret?: number }> = [
  { label: 'Heading', hint: '## ', insert: '## ' },
  { label: 'Subheading', hint: '### ', insert: '### ' },
  { label: 'Bulleted list', hint: '- ', insert: '- ' },
  { label: 'Numbered list', hint: '1. ', insert: '1. ' },
  { label: 'Quote', hint: '> ', insert: '> ' },
  { label: 'Divider', hint: '---', insert: '---\n' },
  { label: 'Code block', hint: '```', insert: '```\n\n```', caret: 4 },
  { label: 'Table', hint: 'grid', insert: '| Name | Value |\n| --- | --- |\n|  |  |\n' },
  { label: 'Reference', hint: '[[', insert: '[[' },
]

export function Editor({ pid, value, onChange, onSave, objectRef, placeholder, rows = 24 }: Props) {
  const area = useRef<HTMLTextAreaElement>(null)
  const menuEl = useRef<HTMLDivElement>(null)
  /**
   * The pending dismissal from `onBlur`.
   *
   * Blur has to wait long enough for a click on a menu row to land, but the
   * wait is what makes it dangerous: focus can come back before it fires, and
   * a timer nobody cancelled then closes a menu the user is actively using.
   * Cancelling on focus is the difference between a menu that feels solid and
   * one that occasionally vanishes for no reason the user can see.
   */
  const dismiss = useRef<number | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [cursor, setCursor] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const { attempt, toast } = useUi()

  const blocks = useMemo(
    () =>
      menu?.kind === 'slash'
        ? BLOCKS.filter((b) => b.label.toLowerCase().includes(menu.query.toLowerCase()))
        : [],
    [menu],
  )

  /** Live search behind `[[`. Debounced, because it fires on every keystroke. */
  useEffect(() => {
    if (menu?.kind !== 'ref') {
      setHits([])
      return
    }
    let live = true
    const t = window.setTimeout(() => {
      api
        .search(pid, menu.query || 'a', { limit: 8 })
        .then((r) => live && setHits(r))
        .catch(() => live && setHits([]))
    }, 90)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [pid, menu])

  useEffect(() => setCursor(0), [menu?.query, menu?.kind])

  /**
   * A menu anchored to the editor is only stable if it is also on screen.
   * The textarea is two dozen rows tall, so its bottom edge is frequently below
   * the fold — `nearest` scrolls the minimum needed and does nothing when the
   * menu is already visible, which is the common case.
   */
  useEffect(() => {
    if (menu) menuEl.current?.scrollIntoView({ block: 'nearest' })
  }, [menu])

  /**
   * Decide whether a menu is open, from the text left of the caret.
   *
   * Derived rather than tracked in state: any edit path — typing, pasting,
   * undo, a programmatic insert — leaves the caret somewhere, and reading the
   * text is the only check that cannot get out of sync with it.
   */
  const syncMenu = useCallback(() => {
    const el = area.current
    if (!el) return
    const upto = el.value.slice(0, el.selectionStart)

    const refAt = upto.lastIndexOf('[[')
    if (refAt >= 0) {
      const query = upto.slice(refAt + 2)
      if (!query.includes(']') && !query.includes('\n')) {
        setMenu({ kind: 'ref', at: refAt, query })
        return
      }
    }

    const lineAt = upto.lastIndexOf('\n') + 1
    const line = upto.slice(lineAt)
    if (line.startsWith('/') && !line.includes(' ')) {
      setMenu({ kind: 'slash', at: lineAt, query: line.slice(1) })
      return
    }
    setMenu(null)
  }, [])

  const replaceRange = useCallback(
    (from: number, to: number, insert: string, caretOffset?: number) => {
      const next = value.slice(0, from) + insert + value.slice(to)
      onChange(next)
      const caret = from + (caretOffset ?? insert.length)
      window.requestAnimationFrame(() => {
        const el = area.current
        if (!el) return
        el.focus()
        el.setSelectionRange(caret, caret)
        syncMenu()
      })
    },
    [value, onChange, syncMenu],
  )

  const acceptRef = useCallback(
    (hit: SearchHit) => {
      if (!menu) return
      const end = (area.current?.selectionStart ?? menu.at) as number
      // The ref is written, the title is not: a link that stores its target's
      // current title goes stale the moment the target is renamed.
      replaceRange(menu.at, end, `[[${hit.ref}]]`)
      setMenu(null)
    },
    [menu, replaceRange],
  )

  const acceptBlock = useCallback(
    (block: (typeof BLOCKS)[number]) => {
      if (!menu) return
      const end = (area.current?.selectionStart ?? menu.at) as number
      replaceRange(menu.at, end, block.insert, block.caret)
      setMenu(null)
    },
    [menu, replaceRange],
  )

  /** Wrap the selection, or insert the markers and put the caret between them. */
  const wrap = useCallback(
    (before: string, after = before) => {
      const el = area.current
      if (!el) return
      const { selectionStart: s, selectionEnd: e } = el
      const selected = value.slice(s, e)
      replaceRange(s, e, `${before}${selected}${after}`, before.length + selected.length)
    },
    [value, replaceRange],
  )

  const upload = useCallback(
    async (files: File[]) => {
      const images = files.filter((f) => f.type.startsWith('image/'))
      if (images.length === 0) return
      setUploading(true)
      for (const file of images) {
        const asset = await attempt(() => api.uploadAsset(pid, file, { objectRef }))
        if (!asset) continue
        // Embedded by slug, not by id: the markdown stays readable, and the
        // page keeps working if the art is regenerated under the same name.
        const el = area.current
        const at = el?.selectionStart ?? value.length
        replaceRange(at, at, `\n![[asset:${asset.slug}]]\n`)
        toast(`${asset.title} added`)
      }
      setUploading(false)
    },
    [pid, objectRef, attempt, toast, value.length, replaceRange],
  )

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const options: unknown[] = menu?.kind === 'ref' ? hits : blocks
    const mod = event.metaKey || event.ctrlKey

    if (mod && event.key === 's') {
      event.preventDefault()
      onSave?.()
      return
    }
    if (mod && event.key === 'b') {
      event.preventDefault()
      wrap('**')
      return
    }
    if (mod && event.key === 'i') {
      event.preventDefault()
      wrap('*')
      return
    }
    if (mod && event.key === 'k') {
      event.preventDefault()
      wrap('[[', ']]')
      window.requestAnimationFrame(syncMenu)
      return
    }

    if (menu && options.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((c) => (c + 1) % options.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((c) => (c - 1 + options.length) % options.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        if (menu.kind === 'ref') acceptRef(hits[cursor]!)
        else acceptBlock(blocks[cursor]!)
        return
      }
    }
    if (event.key === 'Escape' && menu) {
      event.preventDefault()
      setMenu(null)
      return
    }

    // A list that does not continue itself is a list you stop using.
    if (event.key === 'Enter' && !event.shiftKey && !menu) {
      const el = area.current
      if (!el) return
      const upto = value.slice(0, el.selectionStart)
      const line = upto.slice(upto.lastIndexOf('\n') + 1)
      const bullet = /^(\s*)([-*]|\d+\.)\s+/.exec(line)
      if (!bullet) return
      event.preventDefault()
      if (line.trim() === bullet[0].trim()) {
        // An empty bullet means "I am done with this list".
        replaceRange(el.selectionStart - line.length, el.selectionStart, '')
        return
      }
      const marker = /^\d+\.$/.test(bullet[2]!)
        ? `${Number.parseInt(bullet[2]!, 10) + 1}.`
        : bullet[2]
      replaceRange(el.selectionStart, el.selectionStart, `\n${bullet[1]}${marker} `)
    }
  }

  return (
    <div
      className={cn(
        'border-border bg-card flex flex-col overflow-hidden rounded-md border transition-colors',
        // The drop target is the whole editor, and it says so. A drag that
        // lands anywhere over the frame uploads.
        dragging && 'border-primary',
      )}
    >
      <div className="border-border flex shrink-0 flex-wrap items-center gap-0.5 border-b px-1.5 py-1">
        <Button variant="ghost" size="icon-xs" onClick={() => wrap('**')} title="Bold  ⌘B">
          <Bold />
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={() => wrap('*')} title="Italic  ⌘I">
          <Italic />
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={() => wrap('`')} title="Code">
          <Code />
        </Button>
        <Separator orientation="vertical" className="mx-1 !h-4" />
        <Button variant="ghost" size="icon-xs" onClick={() => wrap('## ', '')} title="Heading">
          <Heading2 />
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={() => wrap('- ', '')} title="List">
          <List />
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={() => wrap('> ', '')} title="Quote">
          <Quote />
        </Button>
        <Separator orientation="vertical" className="mx-1 !h-4" />
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground font-mono font-normal"
          onClick={() => {
            wrap('[[', ']]')
            window.requestAnimationFrame(syncMenu)
          }}
          title="Link to anything  ⌘K"
        >
          [[ ]]
        </Button>
        <Button variant="ghost" size="icon-xs" asChild title="Add an image">
          <label className="cursor-pointer">
            <ImagePlus />
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void upload([...(e.target.files ?? [])])}
            />
          </label>
        </Button>
        <span className="flex-1" />
        {uploading && <span className="text-muted-foreground text-xs">uploading…</span>}
        <span className="text-subtle-foreground tabular text-[11px]">
          {value.length} chars · type <code className="font-mono">[[</code> to link,{' '}
          <code className="font-mono">/</code> for blocks
        </span>
      </div>

      <div className="relative">
        <textarea
          ref={area}
          className="placeholder:text-subtle-foreground block w-full resize-y bg-transparent px-3 py-2.5 font-mono text-[13px] leading-[1.65] outline-none"
          value={value}
          rows={rows}
          placeholder={placeholder ?? 'Write. Type [[ to reference anything in the project.'}
          spellCheck
          onChange={(e) => {
            onChange(e.target.value)
            window.requestAnimationFrame(syncMenu)
          }}
          onClick={syncMenu}
          onKeyUp={syncMenu}
          onKeyDown={onKeyDown}
          onFocus={() => {
            if (dismiss.current !== null) window.clearTimeout(dismiss.current)
            dismiss.current = null
          }}
          onBlur={() => {
            dismiss.current = window.setTimeout(() => {
              dismiss.current = null
              setMenu(null)
            }, 140)
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files]
            if (files.some((f) => f.type.startsWith('image/'))) {
              e.preventDefault()
              void upload(files)
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            void upload([...e.dataTransfer.files])
          }}
        />

        {menu?.kind === 'ref' && (
          <div className="pop-menu arrive bottom-2 left-3" ref={menuEl}>
            <div className="kicker px-2 py-1.5">
              {menu.query ? `link to “${menu.query}”` : 'link to anything'}
            </div>
            {hits.length === 0 && (
              <div className="text-muted-foreground px-2 py-1.5 text-[13px]">
                nothing matches yet
              </div>
            )}
            {hits.map((hit, i) => (
              <button
                key={hit.ref}
                type="button"
                className="pop-item"
                data-active={i === cursor || undefined}
                onMouseDown={(e) => {
                  e.preventDefault()
                  acceptRef(hit)
                }}
                onMouseEnter={() => setCursor(i)}
              >
                <span className="glyph">{hit.glyph}</span>
                <span className="label">{hit.title}</span>
                <span className="meta">{hit.ref}</span>
              </button>
            ))}
          </div>
        )}

        {menu?.kind === 'slash' && blocks.length > 0 && (
          <div className="pop-menu arrive bottom-2 left-3" ref={menuEl}>
            <div className="kicker px-2 py-1.5">insert</div>
            {blocks.map((block, i) => (
              <button
                key={block.label}
                type="button"
                className="pop-item"
                data-active={i === cursor || undefined}
                onMouseDown={(e) => {
                  e.preventDefault()
                  acceptBlock(block)
                }}
                onMouseEnter={() => setCursor(i)}
              >
                <span className="label">{block.label}</span>
                <span className="meta">{block.hint}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
