import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type GraphNode, type Prompt } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'
import { Cartridge } from '@/components/cartridge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

const NONE = '__none__'

const SHOTS = [
  'three-quarter portrait',
  'full body turnaround',
  'wide establishing shot',
  'close detail study',
  'orthographic front view',
  'silhouette study',
]

const LIGHTING = [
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

  const rowClass = (isActive: boolean) =>
    cn(
      'w-full justify-start gap-2 px-2 font-normal',
      'data-[active]:bg-accent data-[active]:text-foreground',
      !isActive && 'text-muted-foreground',
    )

  return (
    <div className="grid gap-4 xl:grid-cols-[240px_minmax(0,1fr)_280px]">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="kicker py-1">Prompts ({prompts.length})</div>
        {prompts.map((p) => (
          <Button
            key={p.id}
            variant="ghost"
            size="sm"
            data-active={selected === p.id || undefined}
            className={rowClass(selected === p.id)}
            onClick={() => setSelected(p.id)}
          >
            <span className="min-w-0 flex-1 truncate text-left">{p.title}</span>
            <Badge variant="secondary">{p.status}</Badge>
          </Button>
        ))}

        <div className="kicker mt-3 py-1">Start from a node</div>
        <div className="flex max-h-[260px] flex-col gap-1 overflow-y-auto">
          {nodes
            .filter((n) => n.kindKey !== 'style-guide')
            .slice(0, 40)
            .map((n) => (
              <Button
                key={n.ref}
                variant="ghost"
                size="sm"
                className={rowClass(false)}
                onClick={() => void create(n.ref)}
              >
                <Cartridge name={n.kindKey} size={13} />
                <span className="min-w-0 flex-1 truncate text-left">{n.title}</span>
                <span className="font-mono text-[11px] text-subtle-foreground">
                  {n.kindKey}
                </span>
              </Button>
            ))}
        </div>
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void create(null)}>
          + Blank prompt
        </Button>
      </div>

      <div className="min-w-0">
        {!active ? (
          <EmptyState
            title="No prompt open"
            what="A prompt here is not a saved string. It is a subject bound to a node, a style bound to a style guide, and shot and lighting on top. Change the style guide and every prompt that cites it updates."
            cli="starframe prompt new --node character:main/aldric-the-grey"
            action={
              nodes.length === 0 ? (
                <span className="text-[13px] text-subtle-foreground">
                  Write something in the wiki first.
                </span>
              ) : (
                <Button size="sm" onClick={() => void create(nodes[0]?.ref ?? null)}>
                  Compose one from {nodes[0]?.title}
                </Button>
              )
            }
          />
        ) : (
          <Card className="arrive">
            <CardContent className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <span className="kicker">Prompt</span>
                <span className="flex-1" />
                <span className="font-mono text-[11px] text-subtle-foreground">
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

              <Field label="Subject — seeded from the node, edit freely">
                <Textarea
                  rows={3}
                  className="text-[13px]"
                  value={active.subject}
                  onChange={(e) => void patch(active.id, { subject: e.target.value })}
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Shot">
                  <Picker
                    value={active.shot}
                    options={SHOTS}
                    onChange={(v) => void patch(active.id, { shot: v })}
                  />
                </Field>
                <Field label="Lighting">
                  <Picker
                    value={active.lighting}
                    options={LIGHTING}
                    onChange={(v) => void patch(active.id, { lighting: v })}
                  />
                </Field>
              </div>

              <Field label="Style guide — the link that makes this re-composable">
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
                <div className="rounded-md border border-border bg-background p-2.5 font-mono text-[12.5px] leading-relaxed">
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
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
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
                <span className="flex-1" />
                <span className="text-xs text-subtle-foreground">
                  Generation is a compute plugin — the host holds the keys, not this screen.
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-[13px]">Style guides</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {styles.length === 0 && (
              <p className="m-0 text-[12.5px] text-subtle-foreground">
                None yet. Make a <span className="font-mono">style-guide</span> node in the
                wiki and put the art direction in its Directive field.
              </p>
            )}
            {styles.map((s) => (
              <div key={s.ref} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <strong className="min-w-0 flex-1 truncate text-[13px]">{s.title}</strong>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground"
                    onClick={() => void recompose(s.ref)}
                  >
                    Re-compose
                  </Button>
                </div>
                <div className="text-xs text-muted-foreground">
                  {String(s.fields.directive ?? '').slice(0, 150) || '(no directive set)'}
                </div>
                <div className="tabular font-mono text-[11px] text-subtle-foreground">
                  {prompts.filter((p) => p.styleRef === s.ref).length} prompts cite this
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-[13px]">Hats</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="m-0 text-[12.5px] text-muted-foreground">
              Prompts are written by the{' '}
              {data.hats.find((h) => h.key === 'art-director')?.label ?? 'art director'} hat.
              That hat can write assets and prompts, and cannot touch story or systems.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-[13px] text-muted-foreground">{label}</Label>
      {children}
    </div>
  )
}

/** A select whose empty value is a real option rather than a blank row. */
function Picker({
  value,
  options,
  onChange,
}: {
  value: string
  options: string[]
  onChange: (v: string) => void
}) {
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? '' : v)}>
      <SelectTrigger size="sm" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>—</SelectItem>
        {options.map((s) => (
          <SelectItem key={s} value={s}>
            {s}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
