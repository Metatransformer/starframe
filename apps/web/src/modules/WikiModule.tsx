import { useCallback, useEffect, useMemo, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type GraphNode, type Kind, type NodeContext } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'

/**
 * The wiki. Renders whatever kinds the project declares — it knows nothing about
 * characters or factions, which is what lets a tower-defense project use the
 * same module for towers and waves.
 */
export function WikiModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [nodes, setNodes] = useState<GraphNode[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [ctx, setCtx] = useState<NodeContext | null>(null)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)

  // A hat narrows the wiki to the kinds it owns. Wearing the story hat should
  // not show you the mechanics designer's stat blocks.
  const visibleKinds = useMemo(
    () => (data.activeHat ? data.kinds.filter((k) => k.hat === data.activeHat) : data.kinds),
    [data.kinds, data.activeHat],
  )

  const loadNodes = useCallback(
    () =>
      void attempt(async () => {
        const list = await api.nodes(pid, { q: search || undefined })
        const allowed = new Set(visibleKinds.map((k) => k.key))
        setNodes(list.filter((n) => allowed.has(n.kindKey)))
      }),
    [pid, search, visibleKinds, attempt],
  )

  useEffect(loadNodes, [loadNodes])

  useEffect(() => {
    if (!selected) {
      setCtx(null)
      return
    }
    void attempt(async () => setCtx(await api.node(pid, selected)))
  }, [pid, selected, attempt])

  const byKind = useMemo(() => {
    const map = new Map<string, GraphNode[]>()
    for (const node of nodes) {
      const list = map.get(node.kindKey) ?? []
      list.push(node)
      map.set(node.kindKey, list)
    }
    return map
  }, [nodes])

  if (visibleKinds.length === 0) {
    return (
      <EmptyState
        title="This hat owns no kinds yet"
        what="Kinds are declared, not built in. Add one and it appears here with its own fields, its own list and its own editor."
        cli="gamestack kind add tower --hat mechanics"
      />
    )
  }

  return (
    <div className="grid3">
      <div className="stack">
        <input
          placeholder="Search titles…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {visibleKinds.map((kind) => (
          <div key={kind.key}>
            <div className="kicker" style={{ padding: '2px 9px 4px' }}>
              {kind.glyph} {kind.labelPlural} ({byKind.get(kind.key)?.length ?? 0})
            </div>
            <div className="list">
              {(byKind.get(kind.key) ?? []).map((node) => (
                <button
                  key={node.ref}
                  className={`list-item ${selected === node.ref ? 'active' : ''}`}
                  onClick={() => setSelected(node.ref)}
                >
                  <span style={{ flex: 1 }}>{node.title}</span>
                  {node.actor.startsWith('agent:') && (
                    <span className="tag" title={`written by ${node.actor}`}>
                      ai
                    </span>
                  )}
                </button>
              ))}
              <button className="list-item muted" onClick={() => setCreating(true)}>
                + New {kind.label.toLowerCase()}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="stack">
        {creating && (
          <NewNodeForm
            kinds={visibleKinds}
            onCancel={() => setCreating(false)}
            onCreate={async (kindKey, title) => {
              const node = await attempt(() => api.createNode(pid, { kindKey, title }))
              if (node) {
                setCreating(false)
                setSelected(node.ref)
                loadNodes()
                data.reload()
              }
            }}
          />
        )}

        {!creating && !ctx && (
          <EmptyState
            title="Nothing selected"
            what="Pick something on the left, or start a new entry. Every entry is a node: it has an id, a kind, declared fields and links to other nodes."
            cli="gamestack node new character 'Aldric the Grey'"
            action={
              <button className="primary" onClick={() => setCreating(true)}>
                New entry
              </button>
            }
          />
        )}

        {!creating && ctx && (
          <NodeEditor
            pid={pid}
            ctx={ctx}
            kind={data.kinds.find((k) => k.key === ctx.node.kindKey)}
            onSaved={() => {
              loadNodes()
              void attempt(async () => setCtx(await api.node(pid, ctx.node.ref)))
              data.reload()
            }}
            onNavigate={setSelected}
            onDeleted={() => {
              setSelected(null)
              loadNodes()
              data.reload()
              toast('Deleted')
            }}
          />
        )}
      </div>

      <div className="stack">{ctx && <ContextPanel ctx={ctx} onNavigate={setSelected} />}</div>
    </div>
  )
}

function NewNodeForm({
  kinds,
  onCreate,
  onCancel,
}: {
  kinds: Kind[]
  onCreate: (kindKey: string, title: string) => void
  onCancel: () => void
}) {
  const [kindKey, setKindKey] = useState(kinds[0]?.key ?? '')
  const [title, setTitle] = useState('')
  return (
    <div className="panel stack arrive">
      <h2>New entry</h2>
      <div className="field">
        <label>Kind</label>
        <select value={kindKey} onChange={(e) => setKindKey(e.target.value)}>
          {kinds.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Title</label>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && title.trim() && onCreate(kindKey, title)}
        />
      </div>
      <div className="row">
        <button className="primary" disabled={!title.trim()} onClick={() => onCreate(kindKey, title)}>
          Create
        </button>
        <button className="ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function NodeEditor({
  pid,
  ctx,
  kind,
  onSaved,
  onNavigate,
  onDeleted,
}: {
  pid: string
  ctx: NodeContext
  kind: Kind | undefined
  onSaved: () => void
  onNavigate: (ref: string) => void
  onDeleted: () => void
}) {
  const { attempt, toast } = useUi()
  const { node } = ctx
  const [title, setTitle] = useState(node.title)
  const [body, setBody] = useState(node.body)
  const [fields, setFields] = useState<Record<string, unknown>>(node.fields)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    setTitle(node.title)
    setBody(node.body)
    setFields(node.fields)
    setEditing(false)
  }, [node.ref, node.revision])

  const dirty = title !== node.title || body !== node.body

  const save = async () => {
    // The revision travels with the write. A stale one is refused rather than
    // merged, so a background agent cannot quietly overwrite what you typed.
    const saved = await attempt(() =>
      api.updateNode(pid, node.ref, { title, body, fields, expectRevision: node.revision }),
    )
    if (saved) {
      toast('Saved')
      onSaved()
    }
  }

  const remove = async () => {
    const res = await attempt(() => api.deleteNode(pid, node.ref))
    if (res?.deleted) onDeleted()
    else if (res?.tombstoned) {
      toast('Kept as a tombstone so existing links still resolve')
      onSaved()
    }
  }

  return (
    <div className="panel stack arrive">
      <div className="row">
        <span className="kicker">{kind?.label ?? node.kindKey}</span>
        <span className="spacer" style={{ flex: 1 }} />
        <span className="mono muted">rev {node.revision}</span>
        <span className="mono muted">{relativeTime(node.updatedAt)}</span>
      </div>

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        style={{ fontSize: 19, fontWeight: 600, padding: '7px 9px' }}
      />
      <div className="mono muted">{node.ref}</div>

      {kind && kind.fields.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {kind.fields.map((f) => (
            <div className="field" key={f.key}>
              <label>{f.label}</label>
              {f.type === 'select' ? (
                <select
                  value={String(fields[f.key] ?? '')}
                  onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                >
                  <option value="">—</option>
                  {(f.options ?? []).map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : f.type === 'text' ? (
                <textarea
                  rows={2}
                  value={String(fields[f.key] ?? '')}
                  onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                />
              ) : (
                <input
                  value={String(fields[f.key] ?? '')}
                  onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                />
              )}
            </div>
          ))}
        </div>
      )}

      <div className="row">
        <span className="kicker">Body</span>
        <span style={{ flex: 1 }} />
        <button className="ghost" onClick={() => setEditing((v) => !v)}>
          {editing ? 'Preview' : 'Edit'}
        </button>
      </div>

      {editing ? (
        <textarea
          rows={16}
          value={body}
          autoFocus
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write. Use [[kind:namespace/slug]] to link — backlinks appear on the right automatically."
          style={{ fontFamily: 'var(--serif)', fontSize: 15, lineHeight: 1.7 }}
        />
      ) : (
        <div className="prose" onDoubleClick={() => setEditing(true)}>
          {body ? (
            <Prose body={body} known={new Set(ctx.outgoing.filter((o) => o.target).map((o) => o.edge.object))} onNavigate={onNavigate} />
          ) : (
            <span className="muted">Empty. Double-click to write.</span>
          )}
        </div>
      )}

      <div className="row">
        <button className="primary" disabled={!dirty && editing === false} onClick={() => void save()}>
          Save
        </button>
        <span style={{ flex: 1 }} />
        <button className="ghost" onClick={() => void remove()}>
          Delete
        </button>
      </div>
    </div>
  )
}

/** Renders `[[ref]]` as a link, and marks the ones that point at nothing. */
function Prose({
  body,
  known,
  onNavigate,
}: {
  body: string
  known: Set<string>
  onNavigate: (ref: string) => void
}) {
  const parts = body.split(/(\[\[[^\]]+\]\])/g)
  return (
    <>
      {parts.map((part, i) => {
        const match = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(part)
        if (!match) return <span key={i}>{part}</span>
        const ref = match[1]!.trim()
        const label = match[2]?.trim() || ref.split('/').pop()!.replace(/-/g, ' ')
        const broken = !known.has(ref)
        return (
          <span
            key={i}
            className={`wikilink ${broken ? 'broken' : ''}`}
            title={broken ? `${ref} does not exist yet` : ref}
            onClick={() => !broken && onNavigate(ref)}
          >
            {label}
          </span>
        )
      })}
    </>
  )
}

function ContextPanel({
  ctx,
  onNavigate,
}: {
  ctx: NodeContext
  onNavigate: (ref: string) => void
}) {
  return (
    <>
      <div className="panel stack">
        <h3>Linked from here</h3>
        {ctx.outgoing.length === 0 && <span className="muted">Nothing yet.</span>}
        {ctx.outgoing.map(({ edge, target }) => (
          <button
            key={edge.id}
            className="list-item"
            disabled={!target}
            onClick={() => target && onNavigate(target.ref)}
          >
            <span className="mono muted" style={{ minWidth: 68 }}>
              {edge.predicate}
            </span>
            <span style={{ color: target ? 'var(--accent)' : 'var(--fail)' }}>
              {target?.title ?? `${edge.object} (missing)`}
            </span>
          </button>
        ))}
      </div>

      <div className="panel stack">
        <h3>Backlinks</h3>
        {ctx.incoming.length === 0 && <span className="muted">Nothing links here.</span>}
        {ctx.incoming.map(({ edge, source }) => (
          <button
            key={edge.id}
            className="list-item"
            disabled={!source}
            onClick={() => source && onNavigate(source.ref)}
          >
            <span className="mono muted" style={{ minWidth: 68 }}>
              {edge.predicate}
            </span>
            <span style={{ color: 'var(--accent)' }}>{source?.title ?? edge.subject}</span>
          </button>
        ))}
      </div>

      {ctx.unresolved.length > 0 && (
        <div className="panel stack">
          <h3 style={{ color: 'var(--fail)' }}>Unresolved links</h3>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            These are referenced but do not exist. That is often a to-do list rather than a
            mistake.
          </p>
          {ctx.unresolved.map((ref) => (
            <div key={ref} className="mono" style={{ color: 'var(--fail)' }}>
              {ref}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
