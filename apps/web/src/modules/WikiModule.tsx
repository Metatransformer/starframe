import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Copy, Plus, Star, Trash2 } from 'lucide-react'
import {
  api,
  assetSrc,
  type Asset,
  type GameObject,
  type RefContext,
  type TypeField,
} from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'
import { Markdown, RefChip, useRefs } from '../lib/refs.js'
import { Editor } from '../lib/Editor.js'
import { RefPicker } from '../lib/RefPicker.js'
import type { WorkspaceData } from '../App.js'
import { Cartridge } from '@/components/cartridge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

type TreeType = Awaited<ReturnType<typeof api.tree>>[number]

/** A titled box in the page's right-hand column. */
function SidePanel({
  title,
  count,
  tone,
  children,
}: {
  title: string
  count?: number
  tone?: 'warn'
  children: React.ReactNode
}) {
  return (
    <section
      className={cn(
        'bg-card rounded-md border',
        tone === 'warn' ? 'border-[var(--blocked)]/40' : 'border-border',
      )}
    >
      <div className="kicker flex items-center gap-2 px-2.5 pt-2.5 pb-2">
        {title}
        {count !== undefined && count > 0 && <span className="tabular">{count}</span>}
      </div>
      <div className="px-2.5 pb-2.5">{children}</div>
    </section>
  )
}

/**
 * THE WIKI.
 *
 * A page is an object with a type, a body, typed fields and art. Every one of
 * those four is addressable and linkable, which is what makes this a world
 * model rather than a folder of documents.
 */
export function WikiModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const [params, setParams] = useSearchParams()
  const ref = params.get('ref') ?? ''
  const { attempt, toast } = useUi()
  const refs = useRefs()

  const [tree, setTree] = useState<TreeType[]>([])
  const [context, setContext] = useState<RefContext | null>(null)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState('')

  const loadTree = useCallback(() => {
    void attempt(async () => setTree(await api.tree(pid)))
  }, [pid, attempt])

  const loadPage = useCallback(() => {
    if (!ref) {
      setContext(null)
      return
    }
    setLoading(true)
    void attempt(async () => {
      setContext(await api.object(pid, ref))
    }).finally(() => setLoading(false))
  }, [pid, ref, attempt])

  useEffect(loadTree, [loadTree])
  useEffect(loadPage, [loadPage])

  const open = (next: string) => setParams({ ref: next })

  const create = async (typeKey: string) => {
    const title = window.prompt(`New ${tree.find((t) => t.key === typeKey)?.label ?? typeKey}`)
    if (!title?.trim()) return
    const object = await attempt(() => api.createObject(pid, { typeKey, title: title.trim() }))
    if (!object) return
    refs.invalidate()
    loadTree()
    open(object.ref)
    data.reload()
  }

  // Nav groups come from the types themselves, so adding a type with a new
  // group heading adds the heading. No list of sections exists to update.
  const groups = useMemo(() => {
    const map = new Map<string, TreeType[]>()
    const q = filter.trim().toLowerCase()
    for (const type of tree) {
      const matches =
        !q ||
        type.label.toLowerCase().includes(q) ||
        type.objects.some((o) => o.title.toLowerCase().includes(q))
      if (!matches) continue
      const list = map.get(type.group) ?? []
      list.push(type)
      map.set(type.group, list)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [tree, filter])

  return (
    <div className="grid h-full min-h-0 grid-cols-[236px_1fr] gap-4">
      <aside className="border-border flex min-h-0 flex-col gap-3 overflow-y-auto border-r pr-3">
        <Input
          size="sm"
          value={filter}
          placeholder="Filter pages…"
          onChange={(e) => setFilter(e.target.value)}
        />

        {groups.map(([group, types]) => (
          <div key={group} className="flex flex-col gap-2">
            <div className="kicker">{group}</div>
            {types.map((type) => (
              <div key={type.key} className="flex flex-col">
                <div className="text-muted-foreground group flex items-center gap-1.5 py-0.5 text-[12.5px]">
                  <Cartridge name={type.key} glyph={type.glyph} size={14} />
                  <span className="flex-1 truncate">{type.labelPlural}</span>
                  <span className="tabular text-subtle-foreground font-mono text-[11px]">
                    {type.objectCount}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    onClick={() => void create(type.key)}
                    title={`New ${type.label}`}
                  >
                    <Plus />
                  </Button>
                </div>
                {type.objects
                  .filter(
                    (o) => !filter.trim() || o.title.toLowerCase().includes(filter.toLowerCase()),
                  )
                  .map((object) => (
                    <button
                      key={object.ref}
                      type="button"
                      data-active={object.ref === ref || undefined}
                      className="hover:bg-accent/50 data-[active]:bg-accent data-[active]:text-foreground text-muted-foreground flex items-center gap-1.5 rounded-sm py-1 pr-1.5 pl-4 text-left text-[13px]"
                      onClick={() => open(object.ref)}
                    >
                      {object.coverAssetId && (
                        <img
                          className="art-mat size-4 shrink-0 object-cover"
                          src={assetSrc(pid, object.coverAssetId)}
                          alt=""
                        />
                      )}
                      <span className="truncate">{object.title}</span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        ))}
        {tree.length === 0 && <p className="text-muted-foreground text-[13px]">No types yet.</p>}
      </aside>

      <section className="min-h-0 overflow-y-auto pr-1">
        {!ref && (
          <EmptyState
            title="Pick a page"
            what="Every page here has an address. Reference one from anywhere — another page, a card, a prompt — with [[its ref]], and the link works in both directions."
            cli="starframe wiki new character 'Aldric'"
          />
        )}
        {ref && loading && !context && (
          <p className="text-muted-foreground text-[13px]">Loading…</p>
        )}
        {ref && context && (
          <Page
            key={context.ref}
            pid={pid}
            context={context}
            onChanged={() => {
              refs.invalidate()
              loadPage()
              loadTree()
              data.reload()
            }}
            onOpen={open}
            onToast={toast}
          />
        )}
      </section>
    </div>
  )
}

// ---- one page ---------------------------------------------------------------

function Page({
  pid,
  context,
  onChanged,
  onOpen,
  onToast,
}: {
  pid: string
  context: RefContext
  onChanged: () => void
  onOpen: (ref: string) => void
  onToast: (msg: string) => void
}) {
  const { attempt } = useUi()
  const object = context.object
  const type = context.type

  const [title, setTitle] = useState(object?.title ?? '')
  const [body, setBody] = useState(object?.body ?? '')
  const [fields, setFields] = useState<Record<string, unknown>>(object?.fields ?? {})
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)

  const dirty =
    editing &&
    (title !== object?.title ||
      body !== object?.body ||
      JSON.stringify(fields) !== JSON.stringify(object?.fields ?? {}))

  const save = async () => {
    if (!object) return
    setSaving(true)
    const saved = await attempt(() =>
      api.updateObject(pid, object.ref, {
        title,
        body,
        fields,
        // The revision the edit STARTED from. The server refuses a stale write
        // rather than merging it, because a silent merge is how one agent
        // quietly deletes another's paragraph.
        expectRevision: object.revision,
      }),
    )
    setSaving(false)
    if (!saved) return
    onToast('Saved')
    setEditing(false)
    onChanged()
  }

  const remove = async () => {
    if (!object) return
    const incoming = context.incoming.length
    const message = incoming
      ? `${incoming} thing${incoming === 1 ? '' : 's'} link here. Delete anyway and leave those links broken?`
      : `Delete ${object.title}?`
    if (!window.confirm(message)) return
    const done = await attempt(() =>
      api.deleteObject(pid, object.ref, incoming ? 'tombstone' : 'refuse'),
    )
    if (done) {
      onToast(done.tombstoned ? 'Tombstoned — links still resolve' : 'Deleted')
      onChanged()
    }
  }

  if (!object || !type) {
    // A card or an asset opened through a wiki link: show what we can rather
    // than an error, because the ref is perfectly valid, it just is not a page.
    return (
      <div className="flex flex-col gap-3">
        <h2>{context.resolved.title}</h2>
        <p className="text-muted-foreground m-0 text-[13px]">{context.resolved.subtitle}</p>
        <Backlinks context={context} onOpen={onOpen} />
      </div>
    )
  }

  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <Cartridge name={type.key} glyph={type.glyph} size={24} className="text-muted-foreground" />
          {editing ? (
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="font-display h-9 max-w-[28ch] !text-[22px] font-semibold"
            />
          ) : (
            <h1>{object.title}</h1>
          )}
          <span className="flex-1" />
          {editing ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(false)
                  setTitle(object.title)
                  setBody(object.body)
                  setFields(object.fields)
                }}
              >
                Cancel
              </Button>
              <Button size="sm" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => void remove()}
              >
                Delete
              </Button>
            </>
          )}
        </div>

        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="outline">{type.label}</Badge>
          <code className="text-subtle-foreground font-mono">{object.ref}</code>
          <span className="tabular">
            {object.trust} · rev {object.revision} · {relativeTime(object.updatedAt)}
          </span>
          {object.aliases.length > 0 && (
            <span title={object.aliases.join(', ')}>
              {object.aliases.length} old ref
              {object.aliases.length === 1 ? ' still resolves' : 's still resolve'}
            </span>
          )}
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_270px]">
        <div className="flex min-w-0 flex-col gap-6">
          {editing ? (
            <Editor
              pid={pid}
              value={body}
              onChange={setBody}
              onSave={() => void save()}
              objectRef={object.ref}
              placeholder={type.bodyTemplate ? undefined : 'Write. Type [[ to reference anything.'}
            />
          ) : object.body.trim() ? (
            <Markdown source={object.body} projectId={pid} />
          ) : (
            <p className="text-muted-foreground m-0 text-[13px]">
              Empty.{' '}
              <button
                type="button"
                className="text-[var(--gold-text)] underline-offset-4 hover:underline"
                onClick={() => setEditing(true)}
              >
                Write something
              </button>
              {type.bodyTemplate && ' — this type has a template waiting.'}
            </p>
          )}

          <ArtStrip
            pid={pid}
            assets={context.assets}
            objectRef={object.ref}
            coverAssetId={object.coverAssetId}
            onChanged={onChanged}
            onToast={onToast}
          />
        </div>

        <aside className="flex min-w-0 flex-col gap-3">
          <Fields
            pid={pid}
            type={type}
            values={editing ? fields : object.fields}
            editing={editing}
            onChange={(key, value) => setFields((f) => ({ ...f, [key]: value }))}
          />
          <Backlinks context={context} onOpen={onOpen} />
        </aside>
      </div>
    </article>
  )
}

// ---- typed fields -----------------------------------------------------------

/**
 * The schema, rendered.
 *
 * A `ref` field is a picker over the address space and NOT a text box, because
 * a typed pointer that a human can typo is a typed pointer that will be wrong.
 */
function Fields({
  pid,
  type,
  values,
  editing,
  onChange,
}: {
  pid: string
  type: { fields: TypeField[] }
  values: Record<string, unknown>
  editing: boolean
  onChange: (key: string, value: unknown) => void
}) {
  if (type.fields.length === 0) return null

  return (
    <SidePanel title="Fields">
      <dl className="m-0 flex flex-col gap-2.5">
        {type.fields.map((field) => {
          const value = values[field.key]
          return (
            <div key={field.key} className="flex flex-col gap-1">
              <dt
                className="text-subtle-foreground text-[11.5px] tracking-wide"
                title={field.help}
              >
                {field.label}
                {field.required && <span className="text-destructive ml-0.5">*</span>}
              </dt>
              <dd className="m-0 text-[13px]">
                {editing ? (
                  <FieldInput
                    pid={pid}
                    field={field}
                    value={value}
                    onChange={(v) => onChange(field.key, v)}
                  />
                ) : (
                  <FieldValue field={field} value={value} />
                )}
              </dd>
            </div>
          )
        })}
      </dl>
    </SidePanel>
  )
}

const dash = <span className="text-subtle-foreground">—</span>

function FieldValue({ field, value }: { field: TypeField; value: unknown }) {
  if (value === undefined || value === null || value === '') return dash
  if (field.type === 'ref') return <RefChip refId={String(value)} />
  if (field.type === 'reflist' || field.type === 'multiselect' || field.type === 'list') {
    const list = Array.isArray(value) ? value : [value]
    if (list.length === 0) return dash
    return (
      <span className="flex flex-wrap items-center gap-1">
        {list.map((v, i) =>
          field.type === 'reflist' ? (
            <RefChip key={i} refId={String(v)} />
          ) : (
            <Badge key={i} variant="outline" className="font-normal">
              {String(v)}
            </Badge>
          ),
        )}
      </span>
    )
  }
  if (field.type === 'boolean') return <span>{value ? 'yes' : 'no'}</span>
  if (field.type === 'color') {
    return (
      <span className="flex items-center gap-1.5">
        <span
          className="border-border size-4 rounded-sm border"
          style={{ background: String(value) }}
        />
        <code className="font-mono text-xs">{String(value)}</code>
      </span>
    )
  }
  if (field.type === 'url') {
    return (
      <a href={String(value)} target="_blank" rel="noreferrer noopener" className="break-all">
        {String(value)}
      </a>
    )
  }
  return <span className="break-words whitespace-pre-wrap">{String(value)}</span>
}

function FieldInput({
  pid,
  field,
  value,
  onChange,
}: {
  pid: string
  field: TypeField
  value: unknown
  onChange: (v: unknown) => void
}) {
  switch (field.type) {
    case 'text':
    case 'markdown':
      return (
        <Textarea
          rows={3}
          className="text-[13px]"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'number':
      return (
        <Input
          size="sm"
          type="number"
          className="tabular"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
      )
    case 'boolean':
      return (
        <input
          type="checkbox"
          className="accent-[var(--primary)]"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
      )
    case 'select':
      return (
        // `__none__` rather than '' — Radix reserves the empty string for "no
        // value chosen", so an <SelectItem value=""> throws at mount.
        <Select
          value={String(value ?? '') || '__none__'}
          onValueChange={(v) => onChange(v === '__none__' ? '' : v)}
        >
          <SelectTrigger size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">—</SelectItem>
            {(field.options ?? []).map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    case 'multiselect': {
      const list = Array.isArray(value) ? value.map(String) : []
      return (
        <div className="flex flex-col gap-1">
          {(field.options ?? []).map((o) => (
            <label key={o} className="flex items-center gap-1.5 text-[13px]">
              <input
                type="checkbox"
                className="accent-[var(--primary)]"
                checked={list.includes(o)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...list, o] : list.filter((v) => v !== o))
                }
              />
              {o}
            </label>
          ))}
        </div>
      )
    }
    case 'ref':
    case 'reflist':
      return (
        <RefPicker
          pid={pid}
          value={value}
          many={field.type === 'reflist'}
          typeKeys={field.refTypes}
          onChange={onChange}
        />
      )
    case 'list': {
      const list = Array.isArray(value) ? value.map(String) : []
      return (
        <Input
          size="sm"
          value={list.join(', ')}
          placeholder="comma, separated"
          onChange={(e) =>
            onChange(
              e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
        />
      )
    }
    case 'color':
      return (
        <input
          type="color"
          className="border-border h-7 w-14 cursor-pointer rounded-sm border bg-transparent"
          value={String(value ?? '#888888')}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'date':
      return (
        <Input
          size="sm"
          type="date"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    default:
      return (
        <Input size="sm" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )
  }
}

// ---- art --------------------------------------------------------------------

/**
 * The concept-art strip.
 *
 * Drag an image onto it and it uploads, binds to this page and appears. This is
 * the join the art studio and the wiki were missing: the picture of a character
 * belongs ON the character, not in a separate library that references it.
 */
function ArtStrip({
  pid,
  assets,
  objectRef,
  coverAssetId,
  onChanged,
  onToast,
}: {
  pid: string
  assets: Asset[]
  objectRef: string
  coverAssetId: string | null
  onChanged: () => void
  onToast: (msg: string) => void
}) {
  const { attempt } = useUi()
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const upload = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) return
    setBusy(true)
    for (const file of images) {
      await attempt(() => api.uploadAsset(pid, file, { objectRef }))
    }
    setBusy(false)
    onToast(`${images.length} image${images.length === 1 ? '' : 's'} added`)
    onChanged()
  }

  return (
    <div
      className={cn(
        'art-strip flex flex-col gap-2 rounded-md border border-dashed p-3 transition-colors',
        dragging ? 'border-primary bg-accent/40' : 'border-border',
      )}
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
    >
      <div className="flex items-center gap-2">
        <span className="kicker">Concept art</span>
        <span className="flex-1" />
        {busy && <span className="text-muted-foreground text-xs">uploading…</span>}
        <Button variant="ghost" size="xs" onClick={() => picker.current?.click()}>
          <Plus />
          Add image
        </Button>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void upload([...(e.target.files ?? [])])}
        />
      </div>

      {assets.length === 0 ? (
        <p className="text-muted-foreground m-0 text-[13px]">
          Drop an image here, or generate one in the art studio — it lands on this page either
          way.
        </p>
      ) : (
        // 24px is the minimum gutter between art and anything else.
        <div className="art-gutter flex flex-wrap">
          {assets.map((asset) => (
            <figure key={asset.id} className="m-0 flex w-[168px] flex-col gap-1.5">
              <img
                className="art-mat h-[124px] w-full object-contain"
                data-selected={asset.id === coverAssetId || undefined}
                src={assetSrc(pid, asset.id)}
                alt={asset.title}
              />
              <figcaption className="flex items-center gap-0.5">
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                  {asset.title}
                </span>
                {asset.id !== coverAssetId && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title="Use as this page's cover"
                    onClick={() =>
                      void attempt(() => api.setCover(pid, asset.id)).then((r) => r && onChanged())
                    }
                  >
                    <Star />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  title="Copy the embed for the body"
                  onClick={() => {
                    void navigator.clipboard.writeText(`![[asset:${asset.slug}]]`)
                    onToast(`Copied ![[asset:${asset.slug}]]`)
                  }}
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-destructive"
                  title="Delete"
                  onClick={() => {
                    if (!window.confirm(`Delete ${asset.title}?`)) return
                    void attempt(() => api.deleteAsset(pid, asset.id)).then((r) => r && onChanged())
                  }}
                >
                  <Trash2 />
                </Button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  )
}

// ---- links ------------------------------------------------------------------

/**
 * What points here, and what this points at.
 *
 * Inverses are computed rather than stored, so "mentioned by" can never
 * disagree with "mentions" — there is only one row, read from both ends.
 */
function Backlinks({ context, onOpen }: { context: RefContext; onOpen: (ref: string) => void }) {
  const incoming = useMemo(() => {
    const map = new Map<string, typeof context.incoming>()
    for (const entry of context.incoming) {
      const list = map.get(entry.link.relation) ?? []
      list.push(entry)
      map.set(entry.link.relation, list)
    }
    return [...map.entries()]
  }, [context.incoming])

  const outgoing = useMemo(
    () => context.outgoing.filter((o) => o.link.relation !== 'mentions'),
    [context.outgoing],
  )

  // Read the relation from whichever end the reader is standing at. Under a
  // place, the pages that live there are "residents", not "resides_in".
  const say = (relation: string, direction?: 'inverse') => {
    const entry = context.vocabulary[relation]
    if (!entry) return relation
    return direction === 'inverse' ? entry.inverseLabel : entry.label
  }

  return (
    <>
      {outgoing.length > 0 && (
        <SidePanel title="Points at">
          <div className="flex flex-col gap-1.5">
            {outgoing.map(({ link, target }) => (
              <div key={link.id} className="flex min-w-0 items-center gap-1.5">
                <span className="text-subtle-foreground shrink-0 font-mono text-[11px]">
                  {say(link.relation)}
                </span>
                <RefChip refId={target?.ref ?? link.to} />
              </div>
            ))}
          </div>
        </SidePanel>
      )}

      <SidePanel title="Referenced by" count={context.incoming.length}>
        {context.incoming.length === 0 ? (
          <p className="text-muted-foreground m-0 text-[13px]">Nothing links here yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {incoming.map(([relation, entries]) => (
              <div key={relation} className="flex flex-col gap-0.5">
                <div className="text-subtle-foreground font-mono text-[11px]">
                  {say(relation, 'inverse')}
                </div>
                {entries.map(({ link, source }) => (
                  <button
                    key={link.id}
                    type="button"
                    className="hover:bg-accent/50 flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1 py-1 text-left text-[13px]"
                    onClick={() => onOpen(source?.ref ?? link.from)}
                  >
                    <span className="text-muted-foreground shrink-0">{source?.glyph ?? '?'}</span>
                    <span className="min-w-0 flex-1 truncate">{source?.title ?? link.from}</span>
                    <span className="text-subtle-foreground shrink-0 font-mono text-[11px]">
                      {source?.subtitle}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </SidePanel>

      {context.unresolved.length > 0 && (
        <SidePanel title="Points at nothing yet" tone="warn">
          <div className="flex flex-wrap gap-1">
            {context.unresolved.map((ref) => (
              <code key={ref} className="ref-chip" data-state="broken">
                <span className="text">{ref}</span>
              </code>
            ))}
          </div>
          <p className="text-muted-foreground mt-2 mb-0 text-xs">
            Usually a to-do rather than a mistake — these are the pages someone meant to write.
          </p>
        </SidePanel>
      )}
    </>
  )
}

export type { GameObject }
