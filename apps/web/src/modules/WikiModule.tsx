import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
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

type TreeType = Awaited<ReturnType<typeof api.tree>>[number]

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
    <div className="wiki">
      <aside className="wiki-nav">
        <input
          className="nav-filter"
          value={filter}
          placeholder="Filter pages…"
          onChange={(e) => setFilter(e.target.value)}
        />
        {groups.map(([group, types]) => (
          <div key={group} className="nav-group">
            <div className="kicker nav-group-head">{group}</div>
            {types.map((type) => (
              <div key={type.key} className="nav-type">
                <div className="nav-type-head">
                  <span className="nav-glyph">{type.glyph}</span>
                  <span className="nav-type-label">{type.labelPlural}</span>
                  <span className="muted mono">{type.objectCount}</span>
                  <button className="ghost tiny" onClick={() => void create(type.key)} title={`New ${type.label}`}>
                    +
                  </button>
                </div>
                {type.objects
                  .filter((o) => !filter.trim() || o.title.toLowerCase().includes(filter.toLowerCase()))
                  .map((object) => (
                    <button
                      key={object.ref}
                      className={`nav-item ${object.ref === ref ? 'active' : ''}`}
                      onClick={() => open(object.ref)}
                    >
                      {object.coverAssetId && (
                        <img className="nav-thumb" src={assetSrc(pid, object.coverAssetId)} alt="" />
                      )}
                      {object.title}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        ))}
        {tree.length === 0 && <p className="dim" style={{ padding: 12 }}>No types yet.</p>}
      </aside>

      <section className="wiki-page">
        {!ref && (
          <EmptyState
            title="Pick a page"
            what="Every page here has an address. Reference one from anywhere — another page, a card, a prompt — with [[its ref]], and the link works in both directions."
            cli="gamestack wiki new character 'Aldric'"
          />
        )}
        {ref && loading && !context && <p className="dim">Loading…</p>}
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
    const done = await attempt(() => api.deleteObject(pid, object.ref, incoming ? 'tombstone' : 'refuse'))
    if (done) {
      onToast(done.tombstoned ? 'Tombstoned — links still resolve' : 'Deleted')
      onChanged()
    }
  }

  if (!object || !type) {
    // A card or an asset opened through a wiki link: show what we can rather
    // than an error, because the ref is perfectly valid, it just is not a page.
    return (
      <div className="stack">
        <h2>{context.resolved.title}</h2>
        <p className="dim">{context.resolved.subtitle}</p>
        <Backlinks context={context} onOpen={onOpen} />
      </div>
    )
  }

  return (
    <article className="page">
      <header className="page-head">
        <div className="page-title-row">
          <span className="page-glyph">{type.glyph}</span>
          {editing ? (
            <input className="page-title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          ) : (
            <h1 className="page-title">{object.title}</h1>
          )}
          <span className="spacer" />
          {editing ? (
            <>
              <button className="ghost" onClick={() => { setEditing(false); setTitle(object.title); setBody(object.body); setFields(object.fields) }}>
                Cancel
              </button>
              <button className="primary" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          ) : (
            <>
              <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
              <button className="ghost danger" onClick={() => void remove()}>Delete</button>
            </>
          )}
        </div>
        <div className="page-meta">
          <span className="badge">{type.label}</span>
          <code className="muted">{object.ref}</code>
          <span className="dim">
            {object.trust} · rev {object.revision} · {relativeTime(object.updatedAt)}
          </span>
          {object.aliases.length > 0 && (
            <span className="dim" title={object.aliases.join(', ')}>
              {object.aliases.length} old ref{object.aliases.length === 1 ? ' still resolves' : 's still resolve'}
            </span>
          )}
        </div>
      </header>

      <div className="page-cols">
        <div className="page-main">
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
            <p className="dim">
              Empty. <button className="link" onClick={() => setEditing(true)}>Write something</button>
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

        <aside className="page-side">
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
    <div className="panel">
      <div className="kicker panel-head">Fields</div>
      <dl className="fields">
        {type.fields.map((field) => {
          const value = values[field.key]
          return (
            <div key={field.key} className="field">
              <dt title={field.help}>
                {field.label}
                {field.required && <span className="req">*</span>}
              </dt>
              <dd>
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
    </div>
  )
}

function FieldValue({ field, value }: { field: TypeField; value: unknown }) {
  if (value === undefined || value === null || value === '') return <span className="dim">—</span>
  if (field.type === 'ref') return <RefChip refId={String(value)} />
  if (field.type === 'reflist' || field.type === 'multiselect' || field.type === 'list') {
    const list = Array.isArray(value) ? value : [value]
    if (list.length === 0) return <span className="dim">—</span>
    return (
      <span className="chips">
        {list.map((v, i) =>
          field.type === 'reflist' ? (
            <RefChip key={i} refId={String(v)} />
          ) : (
            <span key={i} className="badge">{String(v)}</span>
          ),
        )}
      </span>
    )
  }
  if (field.type === 'boolean') return <span>{value ? 'yes' : 'no'}</span>
  if (field.type === 'color') {
    return (
      <span className="swatch-row">
        <span className="swatch" style={{ background: String(value) }} />
        <code>{String(value)}</code>
      </span>
    )
  }
  if (field.type === 'url') {
    return (
      <a href={String(value)} target="_blank" rel="noreferrer noopener">
        {String(value)}
      </a>
    )
  }
  return <span className="field-text">{String(value)}</span>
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
        <textarea
          rows={3}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'number':
      return (
        <input
          type="number"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
      )
    case 'boolean':
      return (
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
      )
    case 'select':
      return (
        <select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {(field.options ?? []).map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      )
    case 'multiselect': {
      const list = Array.isArray(value) ? value.map(String) : []
      return (
        <div className="checks">
          {(field.options ?? []).map((o) => (
            <label key={o} className="check">
              <input
                type="checkbox"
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
        <input
          value={list.join(', ')}
          placeholder="comma, separated"
          onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
        />
      )
    }
    case 'color':
      return (
        <input type="color" value={String(value ?? '#888888')} onChange={(e) => onChange(e.target.value)} />
      )
    case 'date':
      return <input type="date" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
    default:
      return <input value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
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
      className={`art-strip ${dragging ? 'dropping' : ''}`}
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
      <div className="strip-head">
        <span className="kicker">Concept art</span>
        <span className="spacer" />
        {busy && <span className="muted">uploading…</span>}
        <button className="ghost tiny" onClick={() => picker.current?.click()}>
          + Add image
        </button>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => void upload([...(e.target.files ?? [])])}
        />
      </div>

      {assets.length === 0 ? (
        <p className="dim strip-empty">
          Drop an image here, or generate one in the art studio — it lands on this page either way.
        </p>
      ) : (
        <div className="strip">
          {assets.map((asset) => (
            <figure key={asset.id} className={`art ${asset.id === coverAssetId ? 'cover' : ''}`}>
              <img src={assetSrc(pid, asset.id)} alt={asset.title} />
              <figcaption>
                <span className="art-title">{asset.title}</span>
                <span className="art-actions">
                  {asset.id !== coverAssetId && (
                    <button
                      className="ghost tiny"
                      title="Use as this page's cover"
                      onClick={() =>
                        void attempt(() => api.setCover(pid, asset.id)).then((r) => r && onChanged())
                      }
                    >
                      ★
                    </button>
                  )}
                  <button
                    className="ghost tiny"
                    title="Copy the embed for the body"
                    onClick={() => {
                      void navigator.clipboard.writeText(`![[asset:${asset.slug}]]`)
                      onToast(`Copied ![[asset:${asset.slug}]]`)
                    }}
                  >
                    ⧉
                  </button>
                  <button
                    className="ghost tiny danger"
                    title="Delete"
                    onClick={() => {
                      if (!window.confirm(`Delete ${asset.title}?`)) return
                      void attempt(() => api.deleteAsset(pid, asset.id)).then((r) => r && onChanged())
                    }}
                  >
                    ×
                  </button>
                </span>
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
        <div className="panel">
          <div className="kicker panel-head">Points at</div>
          <div className="link-list">
            {outgoing.map(({ link, target }) => (
              <div key={link.id} className="link-row">
                <span className="muted mono">{say(link.relation)}</span>
                <RefChip refId={target?.ref ?? link.to} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel">
        <div className="kicker panel-head">
          Referenced by {context.incoming.length > 0 && <span className="muted">{context.incoming.length}</span>}
        </div>
        {context.incoming.length === 0 ? (
          <p className="dim" style={{ padding: '4px 10px 10px' }}>
            Nothing links here yet.
          </p>
        ) : (
          <div className="link-list">
            {incoming.map(([relation, entries]) => (
              <div key={relation} className="backlink-group">
                <div className="muted mono backlink-rel">{say(relation, 'inverse')}</div>
                {entries.map(({ link, source }) => (
                  <button
                    key={link.id}
                    className="backlink"
                    onClick={() => onOpen(source?.ref ?? link.from)}
                  >
                    <span className="chip-glyph">{source?.glyph ?? '?'}</span>
                    <span>{source?.title ?? link.from}</span>
                    <span className="muted mono">{source?.subtitle}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {context.unresolved.length > 0 && (
        <div className="panel warn">
          <div className="kicker panel-head">Points at nothing yet</div>
          <div className="link-list">
            {context.unresolved.map((ref) => (
              <code key={ref} className="broken-ref">{ref}</code>
            ))}
          </div>
          <p className="dim" style={{ padding: '0 10px 10px', margin: 0, fontSize: 12 }}>
            Usually a to-do rather than a mistake — these are the pages someone meant to write.
          </p>
        </div>
      )}
    </>
  )
}

export type { GameObject }
