import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type GraphNode, type Prompt } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'

const SHOTS = [
  '',
  'three-quarter portrait',
  'full body turnaround',
  'wide establishing shot',
  'close detail study',
  'orthographic front view',
  'silhouette study',
]

const LIGHTING = [
  '',
  'overcast window light',
  'low golden hour sun',
  'single hard key light',
  'moonlit, cold rim light',
  'torchlit interior',
  'flat neutral studio light',
]

/**
 * The art studio.
 *
 * The point of this screen is that a prompt is composed from PARTS that stay
 * linked to the graph: a subject pulled from a node, a style pulled from a
 * style-guide node. Editing the style guide re-composes every prompt that cites
 * it, which is the thing a folder of saved prompt strings can never do.
 */
export function ArtModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [prompts, setPrompts] = useState<Prompt[]>([])
  const [nodes, setNodes] = useState<GraphNode[]>([])
  const [styles, setStyles] = useState<GraphNode[]>([])
  const [selected, setSelected] = useState<string | null>(null)

  const load = useCallback(
    () =>
      void attempt(async () => {
        const [p, all] = await Promise.all([api.prompts(pid), api.nodes(pid)])
        setPrompts(p)
        setNodes(all)
        setStyles(all.filter((n) => n.kindKey === 'style-guide'))
      }),
    [pid, attempt],
  )

  useEffect(load, [load])

  const active = prompts.find((p) => p.id === selected) ?? null

  const create = async (nodeRef: string | null) => {
    const source = nodes.find((n) => n.ref === nodeRef)
    const prompt = await attempt(() =>
      api.createPrompt(pid, {
        title: source ? `${source.title} — concept` : 'Untitled concept',
        nodeRef,
        styleRef: styles[0]?.ref ?? null,
      }),
    )
    if (prompt) {
      setSelected(prompt.id)
      load()
    }
  }

  const patch = async (id: string, next: Record<string, unknown>) => {
    const saved = await attempt(() => api.updatePrompt(pid, id, next))
    if (saved) setPrompts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))
  }

  const recompose = async (styleRef: string) => {
    const res = await attempt(() => api.recompose(pid, styleRef))
    if (res) {
      toast(`Re-composed ${res.recomposed} prompt${res.recomposed === 1 ? '' : 's'}`)
      load()
    }
  }

  return (
    <div className="grid3">
      <div className="stack">
        <div className="kicker" style={{ padding: '2px 0 2px' }}>
          Prompts ({prompts.length})
        </div>
        <div className="list">
          {prompts.map((p) => (
            <button
              key={p.id}
              className={`list-item ${selected === p.id ? 'active' : ''}`}
              onClick={() => setSelected(p.id)}
            >
              <span style={{ flex: 1 }}>{p.title}</span>
              <span className="tag">{p.status}</span>
            </button>
          ))}
        </div>

        <div className="kicker" style={{ marginTop: 8 }}>
          Start from a node
        </div>
        <div className="list" style={{ maxHeight: 260, overflowY: 'auto' }}>
          {nodes
            .filter((n) => n.kindKey !== 'style-guide')
            .slice(0, 40)
            .map((n) => (
              <button key={n.ref} className="list-item" onClick={() => void create(n.ref)}>
                <span style={{ flex: 1 }}>{n.title}</span>
                <span className="mono muted">{n.kindKey}</span>
              </button>
            ))}
        </div>
        <button onClick={() => void create(null)}>+ Blank prompt</button>
      </div>

      <div className="stack">
        {!active ? (
          <EmptyState
            title="No prompt open"
            what="A prompt here is not a saved string. It is a subject bound to a node, a style bound to a style guide, and shot and lighting on top. Change the style guide and every prompt that cites it updates."
            cli="gamestack prompt new --node character:main/aldric-the-grey"
            action={
              nodes.length === 0 ? (
                <span className="muted">Write something in the wiki first.</span>
              ) : (
                <button className="primary" onClick={() => void create(nodes[0]?.ref ?? null)}>
                  Compose one from {nodes[0]?.title}
                </button>
              )
            }
          />
        ) : (
          <div className="panel stack arrive">
            <div className="row">
              <span className="kicker">Prompt</span>
              <span style={{ flex: 1 }} />
              <span className="mono muted">{relativeTime(active.updatedAt)}</span>
            </div>

            <div className="field">
              <label>Title</label>
              <input
                value={active.title}
                onChange={(e) => void patch(active.id, { title: e.target.value })}
              />
            </div>

            <div className="field">
              <label>Subject — seeded from the node, edit freely</label>
              <textarea
                rows={3}
                value={active.subject}
                onChange={(e) => void patch(active.id, { subject: e.target.value })}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field">
                <label>Shot</label>
                <select
                  value={active.shot}
                  onChange={(e) => void patch(active.id, { shot: e.target.value })}
                >
                  {SHOTS.map((s) => (
                    <option key={s} value={s}>
                      {s || '—'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Lighting</label>
                <select
                  value={active.lighting}
                  onChange={(e) => void patch(active.id, { lighting: e.target.value })}
                >
                  {LIGHTING.map((s) => (
                    <option key={s} value={s}>
                      {s || '—'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label>Style guide — the link that makes this re-composable</label>
              <select
                value={active.styleRef ?? ''}
                onChange={(e) => void patch(active.id, { styleRef: e.target.value || null })}
              >
                <option value="">none</option>
                {styles.map((s) => (
                  <option key={s.ref} value={s.ref}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Extra detail</label>
              <input
                value={active.detail}
                onChange={(e) => void patch(active.id, { detail: e.target.value })}
              />
            </div>

            <div className="field">
              <label>Composed — this is what a generator receives</label>
              <div
                className="mono"
                style={{
                  background: 'var(--bg)',
                  border: '1px solid var(--line)',
                  padding: 10,
                  lineHeight: 1.6,
                  fontSize: 12.5,
                }}
              >
                {active.composed || <span className="muted">nothing yet</span>}
              </div>
            </div>

            <div className="row">
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(active.composed)
                  toast('Copied')
                }}
              >
                Copy prompt
              </button>
              <button
                className="ghost"
                onClick={() =>
                  void attempt(async () => {
                    await api.deletePrompt(pid, active.id)
                    setSelected(null)
                    load()
                  })
                }
              >
                Delete
              </button>
              <span style={{ flex: 1 }} />
              <span className="muted" style={{ fontSize: 12 }}>
                Generation is a compute plugin — the host holds the keys, not this screen.
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="stack">
        <div className="panel stack">
          <h3>Style guides</h3>
          {styles.length === 0 && (
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              None yet. Make a <span className="mono">style-guide</span> node in the wiki and
              put the art direction in its Directive field.
            </p>
          )}
          {styles.map((s) => (
            <div key={s.ref} className="stack" style={{ gap: 4 }}>
              <div className="row">
                <strong style={{ flex: 1, fontSize: 13 }}>{s.title}</strong>
                <button className="ghost" onClick={() => void recompose(s.ref)}>
                  Re-compose
                </button>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {String(s.fields.directive ?? '').slice(0, 150) || '(no directive set)'}
              </div>
              <div className="mono muted" style={{ fontSize: 11 }}>
                {prompts.filter((p) => p.styleRef === s.ref).length} prompts cite this
              </div>
            </div>
          ))}
        </div>

        <div className="panel stack">
          <h3>Hats</h3>
          <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
            Prompts are written by the {data.hats.find((h) => h.key === 'art-director')?.label ??
              'art director'}{' '}
            hat. That hat can write assets and prompts, and cannot touch story or systems.
          </p>
        </div>
      </div>
    </div>
  )
}
