import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { WorkspaceData } from '../App.js'
import { api, assetSrc, type Asset, type GameObject, type Prompt } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'
import { RefChip, useRefs } from '../lib/refs.js'
import { RefPicker } from '../lib/RefPicker.js'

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
 * THE ART STUDIO.
 *
 * Two halves that were previously unconnected: a prompt composed from parts
 * that stay linked to the graph, and the images themselves. An image made here
 * binds to the page it depicts, so it appears on that page's art strip without
 * anyone filing it — and a page's cover shows up in every hover preview of it,
 * anywhere in the app.
 */
export function ArtModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [params, setParams] = useSearchParams()
  const refs = useRefs()

  const [tab, setTab] = useState<'library' | 'prompts'>('library')
  const [prompts, setPrompts] = useState<Prompt[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [objects, setObjects] = useState<GameObject[]>([])
  const [styles, setStyles] = useState<Array<{ ref: string; title: string; typeKey: string }>>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const load = useCallback(
    () =>
      void attempt(async () => {
        const [p, a, all, st] = await Promise.all([
          api.prompts(pid),
          api.assets(pid),
          api.objects(pid, { limit: 400 }),
          api.styles(pid),
        ])
        setPrompts(p)
        setAssets(a)
        setObjects(all)
        setStyles(st)
      }),
    [pid, attempt],
  )

  useEffect(load, [load])

  // Arriving from a ref (`asset:slug`) opens the library on that image.
  useEffect(() => {
    const ref = params.get('ref') ?? ''
    if (ref.startsWith('asset:')) setTab('library')
    if (ref.startsWith('prompt:')) {
      setTab('prompts')
      const hit = prompts.find((p) => `prompt:${p.slug}` === ref)
      if (hit) setSelected(hit.id)
    }
  }, [params, prompts])

  const active = prompts.find((p) => p.id === selected) ?? null

  const upload = async (files: File[], objectRef?: string) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) return
    for (const file of images) {
      await attempt(() => api.uploadAsset(pid, file, { objectRef }))
    }
    toast(`${images.length} image${images.length === 1 ? '' : 's'} added`)
    refs.invalidate()
    load()
    data.reload()
  }

  const create = async (objectRef: string | null) => {
    const source = objects.find((o) => o.ref === objectRef)
    const prompt = await attempt(() =>
      api.createPrompt(pid, {
        title: source ? `${source.title} — concept` : 'Untitled concept',
        objectRef,
        styleRef: styles[0]?.ref ?? null,
      }),
    )
    if (prompt) {
      setTab('prompts')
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
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>Art studio</h1>
        <span className="spacer" style={{ flex: 1 }} />
        <div className="tabs">
          <button className={`pill ${tab === 'library' ? 'on' : ''}`} onClick={() => setTab('library')}>
            Library <span className="muted">{assets.length}</span>
          </button>
          <button className={`pill ${tab === 'prompts' ? 'on' : ''}`} onClick={() => setTab('prompts')}>
            Prompts <span className="muted">{prompts.length}</span>
          </button>
        </div>
      </div>

      {tab === 'library' && (
        <div
          className={`library ${dragging ? 'dropping' : ''}`}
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
            <span className="kicker">Every image in the project</span>
            <span className="spacer" />
            <button className="ghost tiny" onClick={() => picker.current?.click()}>+ Upload</button>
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
            <EmptyState
              title="No art yet"
              what="Drop images anywhere on this panel, or on a wiki page to bind them to it directly. An image bound to a page becomes that page's cover art and shows in every preview of it across the app."
              cli="starframe asset add ./concept.png --for character:main/aldric"
            />
          ) : (
            <div className="gallery">
              {assets.map((asset) => (
                <AssetCard
                  key={asset.id}
                  pid={pid}
                  asset={asset}
                  onChanged={() => {
                    refs.invalidate()
                    load()
                  }}
                  onOpenObject={(ref) => setParams({ ref })}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'prompts' && (
        <div className="grid3">
          <div className="stack">
            <div className="kicker">Prompts</div>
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

            <div className="kicker" style={{ marginTop: 8 }}>Start from a page</div>
            <div className="list" style={{ maxHeight: 260, overflowY: 'auto' }}>
              {objects.slice(0, 60).map((o) => (
                <button key={o.ref} className="list-item" onClick={() => void create(o.ref)}>
                  <span style={{ flex: 1 }}>{o.title}</span>
                  <span className="mono muted">{o.typeKey}</span>
                </button>
              ))}
            </div>
            <button onClick={() => void create(null)}>+ Blank prompt</button>
          </div>

          <div className="stack">
            {!active ? (
              <EmptyState
                title="No prompt open"
                what="A prompt here is not a saved string. It is a subject bound to a page, a style bound to a page that declares art direction, and shot and lighting on top. Change the style and every prompt that cites it re-composes."
                cli="starframe prompt new --for character:main/aldric-the-grey"
                action={
                  objects.length === 0 ? (
                    <span className="muted">Write something in the wiki first.</span>
                  ) : (
                    <button className="primary" onClick={() => void create(objects[0]?.ref ?? null)}>
                      Compose one from {objects[0]?.title}
                    </button>
                  )
                }
              />
            ) : (
              <div className="panel stack arrive">
                <div className="row">
                  <span className="kicker">Prompt</span>
                  <code className="muted">prompt:{active.slug}</code>
                  <span style={{ flex: 1 }} />
                  <span className="mono muted">{relativeTime(active.updatedAt)}</span>
                </div>

                <div className="field">
                  <label>Title</label>
                  <input value={active.title} onChange={(e) => void patch(active.id, { title: e.target.value })} />
                </div>

                <div className="field">
                  <label>For which page</label>
                  <RefPicker
                    pid={pid}
                    value={active.objectRef ?? ''}
                    many={false}
                    onChange={(v) => void patch(active.id, { objectRef: v || null })}
                  />
                </div>

                <div className="field">
                  <label>Subject — seeded from the page, edit freely</label>
                  <textarea
                    rows={3}
                    value={active.subject}
                    onChange={(e) => void patch(active.id, { subject: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="field">
                    <label>Shot</label>
                    <select value={active.shot} onChange={(e) => void patch(active.id, { shot: e.target.value })}>
                      {SHOTS.map((s) => (
                        <option key={s} value={s}>{s || '—'}</option>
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
                        <option key={s} value={s}>{s || '—'}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label>Art direction — any page that declares it</label>
                  <select
                    value={active.styleRef ?? ''}
                    onChange={(e) => void patch(active.id, { styleRef: e.target.value || null })}
                  >
                    <option value="">none</option>
                    {styles.map((s) => (
                      <option key={s.ref} value={s.ref}>{s.title}</option>
                    ))}
                  </select>
                  <span className="hint dim">
                    Offered because the page's type declares the “defines art direction”
                    capability — no type key is hardcoded here.
                  </span>
                </div>

                <div className="field">
                  <label>Extra detail</label>
                  <input value={active.detail} onChange={(e) => void patch(active.id, { detail: e.target.value })} />
                </div>

                <div className="field">
                  <label>Composed — this is what a generator receives</label>
                  <div className="composed mono">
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
                  <label className="button-like" title="Attach the image you generated">
                    Attach result
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: 'none' }}
                      onChange={(e) =>
                        void (async () => {
                          for (const file of [...(e.target.files ?? [])]) {
                            await attempt(() =>
                              api.uploadAsset(pid, file, {
                                objectRef: active.objectRef ?? undefined,
                                promptId: active.id,
                                title: active.title,
                              }),
                            )
                          }
                          toast(
                            active.objectRef
                              ? `Attached — it is now on ${active.objectRef}`
                              : 'Attached to the library',
                          )
                          refs.invalidate()
                          load()
                        })()
                      }
                    />
                  </label>
                  <button
                    className="ghost danger"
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
                </div>

                <PromptResults pid={pid} promptId={active.id} assets={assets} />
              </div>
            )}
          </div>

          <div className="stack">
            <div className="panel stack">
              <h3>Art direction</h3>
              {styles.length === 0 && (
                <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                  No page declares art direction yet. Give a type the “defines art direction”
                  capability in the schema editor, then write the direction on a page of that type.
                </p>
              )}
              {styles.map((s) => (
                <div key={s.ref} className="stack" style={{ gap: 4 }}>
                  <div className="row">
                    <span style={{ flex: 1 }}>
                      <RefChip refId={s.ref} />
                    </span>
                    <button className="ghost tiny" onClick={() => void recompose(s.ref)}>
                      Re-compose
                    </button>
                  </div>
                  <div className="mono muted" style={{ fontSize: 11 }}>
                    {prompts.filter((p) => p.styleRef === s.ref).length} prompts cite this
                  </div>
                </div>
              ))}
            </div>

            <div className="panel stack">
              <h3>Who may write art</h3>
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                {data.roles
                  .filter((r) => r.scope.write.includes('asset') || r.scope.write.includes('*'))
                  .map((r) => r.label)
                  .join(', ') || 'Nobody — no role has the asset scope.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function PromptResults({ pid, promptId, assets }: { pid: string; promptId: string; assets: Asset[] }) {
  const results = assets.filter((a) => a.promptId === promptId)
  if (results.length === 0) return null
  return (
    <div className="field">
      <label>Results</label>
      <div className="strip">
        {results.map((asset) => (
          <figure key={asset.id} className="art">
            <img src={assetSrc(pid, asset.id)} alt={asset.title} />
            <figcaption>
              <span className="art-title">{asset.title}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  )
}

function AssetCard({
  pid,
  asset,
  onChanged,
  onOpenObject,
}: {
  pid: string
  asset: Asset
  onChanged: () => void
  onOpenObject: (ref: string) => void
}) {
  const { attempt, toast } = useUi()
  const [binding, setBinding] = useState(false)

  return (
    <figure className="art gallery-item">
      <img src={assetSrc(pid, asset.id)} alt={asset.title} />
      <figcaption>
        <span className="art-title" title={asset.title}>{asset.title}</span>
        <code className="muted">asset:{asset.slug}</code>
        <span className="dim" style={{ fontSize: 11 }}>
          {asset.width > 0 ? `${asset.width}×${asset.height} · ` : ''}
          {Math.round(asset.bytes / 1024)} KB
        </span>

        {binding ? (
          <RefPicker
            pid={pid}
            value={asset.objectRef ?? ''}
            many={false}
            onChange={(v) =>
              void attempt(() => api.updateAsset(pid, asset.id, { objectRef: (v as string) || null })).then(
                (r) => {
                  if (r) {
                    setBinding(false)
                    onChanged()
                  }
                },
              )
            }
          />
        ) : asset.objectRef ? (
          // A chip rather than the raw ref: it resolves to the page's real title
          // and glyph, and it says so plainly when the page it names is gone.
          <span className="art-binding">
            <span className="dim">on</span>
            <RefChip refId={asset.objectRef} />
            <button className="ghost tiny" onClick={() => setBinding(true)}>change</button>
          </span>
        ) : (
          <button className="ghost tiny" onClick={() => setBinding(true)}>
            attach to a page
          </button>
        )}

        <span className="art-actions">
          <button
            className="ghost tiny"
            title="Copy the embed"
            onClick={() => {
              void navigator.clipboard.writeText(`![[asset:${asset.slug}]]`)
              toast(`Copied ![[asset:${asset.slug}]]`)
            }}
          >
            ⧉
          </button>
          {asset.objectRef && (
            <button
              className="ghost tiny"
              title="Make this the page's cover"
              onClick={() => void attempt(() => api.setCover(pid, asset.id)).then((r) => r && onChanged())}
            >
              ★
            </button>
          )}
          <button
            className="ghost tiny danger"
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
  )
}
