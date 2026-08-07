import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Copy, Plus, Star, Trash2, Upload } from 'lucide-react'
import type { WorkspaceData } from '../App.js'
import { api, assetSrc, type Asset, type GameObject, type Prompt } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'
import { RefChip, useRefs } from '../lib/refs.js'
import { RefPicker } from '../lib/RefPicker.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

/** Radix reserves '' for "nothing chosen", so "no choice" needs its own key. */
const NONE = '__none__'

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

/** A labelled control in the prompt composer. */
function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-[12.5px] font-normal">{label}</Label>
      {children}
      {hint && <span className="text-subtle-foreground text-[11.5px] leading-snug">{hint}</span>}
    </div>
  )
}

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
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h1>Art studio</h1>
        <span className="flex-1" />
        <Tabs value={tab} onValueChange={(v) => setTab(v as 'library' | 'prompts')}>
          <TabsList>
            <TabsTrigger value="library">
              Library <span className="tabular text-subtle-foreground">{assets.length}</span>
            </TabsTrigger>
            <TabsTrigger value="prompts">
              Prompts <span className="tabular text-subtle-foreground">{prompts.length}</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {tab === 'library' && (
        <div
          className={cn(
            'flex flex-col gap-3 rounded-md border border-dashed p-3 transition-colors',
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
            <span className="kicker">Every image in the project</span>
            <span className="flex-1" />
            <Button variant="ghost" size="xs" onClick={() => picker.current?.click()}>
              <Upload />
              Upload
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
            <EmptyState
              title="No art yet"
              what="Drop images anywhere on this panel, or on a wiki page to bind them to it directly. An image bound to a page becomes that page's cover art and shows in every preview of it across the app."
              cli="starframe asset add ./concept.png --for character:main/aldric"
            />
          ) : (
            // 24px minimum gutter between art and anything else.
            <div className="art-gutter grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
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
        <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_240px]">
          <div className="flex flex-col gap-2">
            <div className="kicker">Prompts</div>
            <div className="flex flex-col gap-0.5">
              {prompts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-active={selected === p.id || undefined}
                  className="hover:bg-accent/50 data-[active]:bg-accent data-[active]:text-foreground text-muted-foreground flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-[13px]"
                  onClick={() => setSelected(p.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  <Badge variant="outline" className="shrink-0 font-normal">
                    {p.status}
                  </Badge>
                </button>
              ))}
            </div>

            <div className="kicker mt-2">Start from a page</div>
            <div className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto">
              {objects.slice(0, 60).map((o) => (
                <button
                  key={o.ref}
                  type="button"
                  className="hover:bg-accent/50 text-muted-foreground flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-[13px]"
                  onClick={() => void create(o.ref)}
                >
                  <span className="min-w-0 flex-1 truncate">{o.title}</span>
                  <span className="text-subtle-foreground shrink-0 font-mono text-[11px]">
                    {o.typeKey}
                  </span>
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={() => void create(null)}>
              <Plus />
              Blank prompt
            </Button>
          </div>

          <div className="min-w-0">
            {!active ? (
              <EmptyState
                title="No prompt open"
                what="A prompt here is not a saved string. It is a subject bound to a page, a style bound to a page that declares art direction, and shot and lighting on top. Change the style and every prompt that cites it re-composes."
                cli="starframe prompt new --for character:main/aldric-the-grey"
                action={
                  objects.length === 0 ? (
                    <span className="text-muted-foreground text-[13px]">
                      Write something in the wiki first.
                    </span>
                  ) : (
                    <Button size="sm" onClick={() => void create(objects[0]?.ref ?? null)}>
                      Compose one from {objects[0]?.title}
                    </Button>
                  )
                }
              />
            ) : (
              <div className="border-border bg-card arrive flex flex-col gap-3.5 rounded-md border p-3.5">
                <div className="flex items-center gap-2">
                  <span className="kicker">Prompt</span>
                  <code className="text-subtle-foreground font-mono text-xs">
                    prompt:{active.slug}
                  </code>
                  <span className="flex-1" />
                  <span className="text-subtle-foreground font-mono text-[11px]">
                    {relativeTime(active.updatedAt)}
                  </span>
                </div>

                <Field label="Title">
                  <Input
                    size="sm"
                    value={active.title}
                    onChange={(e) => void patch(active.id, { title: e.target.value })}
                  />
                </Field>

                <Field label="For which page">
                  <RefPicker
                    pid={pid}
                    value={active.objectRef ?? ''}
                    many={false}
                    onChange={(v) => void patch(active.id, { objectRef: v || null })}
                  />
                </Field>

                <Field label="Subject — seeded from the page, edit freely">
                  <Textarea
                    rows={3}
                    className="text-[13px]"
                    value={active.subject}
                    onChange={(e) => void patch(active.id, { subject: e.target.value })}
                  />
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Shot">
                    <Select
                      value={active.shot || NONE}
                      onValueChange={(v) => void patch(active.id, { shot: v === NONE ? '' : v })}
                    >
                      <SelectTrigger size="sm" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SHOTS.map((s) => (
                          <SelectItem key={s || NONE} value={s || NONE}>
                            {s || '—'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Lighting">
                    <Select
                      value={active.lighting || NONE}
                      onValueChange={(v) =>
                        void patch(active.id, { lighting: v === NONE ? '' : v })
                      }
                    >
                      <SelectTrigger size="sm" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LIGHTING.map((s) => (
                          <SelectItem key={s || NONE} value={s || NONE}>
                            {s || '—'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <Field
                  label="Art direction — any page that declares it"
                  hint="Offered because the page's type declares the “defines art direction” capability — no type key is hardcoded here."
                >
                  <Select
                    value={active.styleRef ?? NONE}
                    onValueChange={(v) =>
                      void patch(active.id, { styleRef: v === NONE ? null : v })
                    }
                  >
                    <SelectTrigger size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>none</SelectItem>
                      {styles.map((s) => (
                        <SelectItem key={s.ref} value={s.ref}>
                          {s.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="Extra detail">
                  <Input
                    size="sm"
                    value={active.detail}
                    onChange={(e) => void patch(active.id, { detail: e.target.value })}
                  />
                </Field>

                <Field label="Composed — this is what a generator receives">
                  <div className="bg-muted border-border rounded-md border px-2.5 py-2 font-mono text-[12.5px] leading-relaxed break-words">
                    {active.composed || (
                      <span className="text-subtle-foreground">nothing yet</span>
                    )}
                  </div>
                </Field>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard.writeText(active.composed)
                      toast('Copied')
                    }}
                  >
                    Copy prompt
                  </Button>
                  <Button variant="outline" size="sm" asChild title="Attach the image you generated">
                    <label className="cursor-pointer">
                      Attach result
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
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
                  </Button>
                  <span className="flex-1" />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      void attempt(async () => {
                        await api.deletePrompt(pid, active.id)
                        setSelected(null)
                        load()
                      })
                    }
                  >
                    Delete
                  </Button>
                </div>

                <PromptResults pid={pid} promptId={active.id} assets={assets} />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <section className="border-border bg-card flex flex-col gap-2.5 rounded-md border p-3">
              <h3>Art direction</h3>
              {styles.length === 0 && (
                <p className="text-muted-foreground m-0 text-[12.5px]">
                  No page declares art direction yet. Give a type the “defines art direction”
                  capability in the schema editor, then write the direction on a page of that
                  type.
                </p>
              )}
              {styles.map((s) => (
                <div key={s.ref} className="flex flex-col gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 flex-1">
                      <RefChip refId={s.ref} />
                    </span>
                    <Button variant="ghost" size="xs" onClick={() => void recompose(s.ref)}>
                      Re-compose
                    </Button>
                  </div>
                  <div className="tabular text-subtle-foreground font-mono text-[11px]">
                    {prompts.filter((p) => p.styleRef === s.ref).length} prompts cite this
                  </div>
                </div>
              ))}
            </section>

            <section className="border-border bg-card flex flex-col gap-2 rounded-md border p-3">
              <h3>Who may write art</h3>
              <p className="text-muted-foreground m-0 text-[12.5px]">
                {data.roles
                  .filter((r) => r.scope.write.includes('asset') || r.scope.write.includes('*'))
                  .map((r) => r.label)
                  .join(', ') || 'Nobody — no role has the asset scope.'}
              </p>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}

function PromptResults({
  pid,
  promptId,
  assets,
}: {
  pid: string
  promptId: string
  assets: Asset[]
}) {
  const results = assets.filter((a) => a.promptId === promptId)
  if (results.length === 0) return null
  return (
    <Field label="Results">
      <div className="art-gutter flex flex-wrap">
        {results.map((asset) => (
          <figure key={asset.id} className="m-0 flex w-[168px] flex-col gap-1.5">
            <img
              className="art-mat h-[124px] w-full object-contain"
              src={assetSrc(pid, asset.id)}
              alt={asset.title}
            />
            <figcaption className="text-muted-foreground truncate text-xs">
              {asset.title}
            </figcaption>
          </figure>
        ))}
      </div>
    </Field>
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
    <figure className="m-0 flex min-w-0 flex-col gap-1.5">
      <button
        type="button"
        className="art-mat block h-[150px] w-full"
        title={`Open ${asset.title}`}
        onClick={() => onOpenObject(`asset:${asset.slug}`)}
      >
        <img
          className="size-full object-contain"
          src={assetSrc(pid, asset.id)}
          alt={asset.title}
        />
      </button>

      <figcaption className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-[13px]" title={asset.title}>
          {asset.title}
        </span>
        <code className="text-subtle-foreground truncate font-mono text-[11px]">
          asset:{asset.slug}
        </code>
        <span className="tabular text-subtle-foreground text-[11px]">
          {asset.width > 0 ? `${asset.width}×${asset.height} · ` : ''}
          {Math.round(asset.bytes / 1024)} KB
        </span>

        {binding ? (
          <RefPicker
            pid={pid}
            value={asset.objectRef ?? ''}
            many={false}
            onChange={(v) =>
              void attempt(() =>
                api.updateAsset(pid, asset.id, { objectRef: (v as string) || null }),
              ).then((r) => {
                if (r) {
                  setBinding(false)
                  onChanged()
                }
              })
            }
          />
        ) : asset.objectRef ? (
          // A chip rather than the raw ref: it resolves to the page's real title
          // and glyph, and it says so plainly when the page it names is gone.
          <span className="flex min-w-0 items-center gap-1 text-[11.5px]">
            <span className="text-subtle-foreground shrink-0">on</span>
            <RefChip refId={asset.objectRef} />
            <Button variant="ghost" size="xs" onClick={() => setBinding(true)}>
              change
            </Button>
          </span>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground self-start"
            onClick={() => setBinding(true)}
          >
            attach to a page
          </Button>
        )}

        <span className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            title="Copy the embed"
            onClick={() => {
              void navigator.clipboard.writeText(`![[asset:${asset.slug}]]`)
              toast(`Copied ![[asset:${asset.slug}]]`)
            }}
          >
            <Copy />
          </Button>
          {asset.objectRef && (
            <Button
              variant="ghost"
              size="icon-xs"
              title="Make this the page's cover"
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
            className="text-muted-foreground hover:text-destructive"
            title="Delete"
            onClick={() => {
              if (!window.confirm(`Delete ${asset.title}?`)) return
              void attempt(() => api.deleteAsset(pid, asset.id)).then((r) => r && onChanged())
            }}
          >
            <Trash2 />
          </Button>
        </span>
      </figcaption>
    </figure>
  )
}
