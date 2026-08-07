import { useCallback, useEffect, useMemo, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type GraphNode, type Kind, type NodeContext } from '../lib/api.js'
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

const rowClass = (active: boolean) =>
  cn(
    'w-full justify-start gap-2 px-2 font-normal',
    'data-[active]:bg-accent data-[active]:text-foreground',
    !active && 'text-muted-foreground',
  )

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
        cli="starframe kind add tower --hat mechanics"
      />
    )
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[240px_minmax(0,1fr)_280px]">
      <div className="flex min-w-0 flex-col gap-3">
        <Input
          size="sm"
          placeholder="Search titles…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {visibleKinds.map((kind) => (
          <div key={kind.key} className="flex flex-col gap-1">
            <div className="kicker flex items-center gap-1.5 px-2 py-1">
              <Cartridge name={kind.key} glyph={kind.glyph} size={12} />
              {kind.labelPlural} ({byKind.get(kind.key)?.length ?? 0})
            </div>
            {(byKind.get(kind.key) ?? []).map((node) => (
              <Button
                key={node.ref}
                variant="ghost"
                size="sm"
                data-active={selected === node.ref || undefined}
                className={rowClass(selected === node.ref)}
                onClick={() => setSelected(node.ref)}
              >
                <span className="min-w-0 flex-1 truncate text-left">{node.title}</span>
                {node.actor.startsWith('agent:') && (
                  <Badge variant="secondary" title={`written by ${node.actor}`}>
                    ai
                  </Badge>
                )}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start px-2 font-normal text-subtle-foreground"
              onClick={() => setCreating(true)}
            >
              + New {kind.label.toLowerCase()}
            </Button>
          </div>
        ))}
      </div>

      <div className="min-w-0">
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
            cli="starframe node new character 'Aldric the Grey'"
            action={
              <Button size="sm" onClick={() => setCreating(true)}>
                New entry
              </Button>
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

      <div className="flex min-w-0 flex-col gap-3">
        {ctx && <ContextPanel ctx={ctx} onNavigate={setSelected} />}
      </div>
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
    <Card className="arrive">
      <CardHeader>
        <CardTitle>New entry</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label className="text-[13px]">Kind</Label>
          <Select value={kindKey} onValueChange={setKindKey}>
            <SelectTrigger size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((k) => (
                <SelectItem key={k.key} value={k.key}>
                  {k.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label className="text-[13px]">Title</Label>
          <Input
            size="sm"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && title.trim() && onCreate(kindKey, title)}
          />
        </div>
        <div className="flex gap-2">
          <Button size="sm" disabled={!title.trim()} onClick={() => onCreate(kindKey, title)}>
            Create
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </CardContent>
    </Card>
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
    <Card className="arrive">
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Cartridge name={node.kindKey} glyph={kind?.glyph} size={13} />
          <span className="kicker">{kind?.label ?? node.kindKey}</span>
          <span className="flex-1" />
          <span className="tabular font-mono text-[11px] text-subtle-foreground">
            rev {node.revision}
          </span>
          <span className="font-mono text-[11px] text-subtle-foreground">
            {relativeTime(node.updatedAt)}
          </span>
        </div>

        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="h-auto py-1.5 font-display text-[19px] font-semibold md:text-[19px]"
        />
        <div className="-mt-2 font-mono text-[11px] text-subtle-foreground">{node.ref}</div>

        {kind && kind.fields.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {kind.fields.map((f) => (
              <div className="flex flex-col gap-1.5" key={f.key}>
                <Label className="text-[13px] text-muted-foreground">{f.label}</Label>
                {f.type === 'select' ? (
                  <Select
                    value={String(fields[f.key] ?? '') || NONE}
                    onValueChange={(v) =>
                      setFields({ ...fields, [f.key]: v === NONE ? '' : v })
                    }
                  >
                    <SelectTrigger size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>—</SelectItem>
                      {(f.options ?? []).map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : f.type === 'text' ? (
                  <Textarea
                    rows={2}
                    className="text-[13px]"
                    value={String(fields[f.key] ?? '')}
                    onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                  />
                ) : (
                  <Input
                    size="sm"
                    value={String(fields[f.key] ?? '')}
                    onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <span className="kicker">Body</span>
          <span className="flex-1" />
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? 'Preview' : 'Edit'}
          </Button>
        </div>

        {editing ? (
          <Textarea
            rows={16}
            value={body}
            autoFocus
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write. Use [[kind:namespace/slug]] to link — backlinks appear on the right automatically."
            className="prose-node max-w-none md:text-[15.5px]"
          />
        ) : (
          <div className="prose-node" onDoubleClick={() => setEditing(true)}>
            {body ? (
              <Prose
                body={body}
                known={new Set(ctx.outgoing.filter((o) => o.target).map((o) => o.edge.object))}
                onNavigate={onNavigate}
              />
            ) : (
              <span className="text-subtle-foreground">Empty. Double-click to write.</span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button size="sm" disabled={!dirty && editing === false} onClick={() => void save()}>
            Save
          </Button>
          <span className="flex-1" />
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => void remove()}
          >
            Delete
          </Button>
        </div>
      </CardContent>
    </Card>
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
            role="link"
            tabIndex={broken ? -1 : 0}
            className={cn(
              'cursor-pointer underline decoration-dotted underline-offset-2',
              broken ? 'cursor-help text-[var(--fail)]' : 'text-primary',
            )}
            title={broken ? `${ref} does not exist yet` : ref}
            onClick={() => !broken && onNavigate(ref)}
            onKeyDown={(e) => e.key === 'Enter' && !broken && onNavigate(ref)}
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
      <Card>
        <CardHeader>
          <CardTitle className="text-[13px]">Linked from here</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1">
          {ctx.outgoing.length === 0 && (
            <span className="text-[13px] text-subtle-foreground">Nothing yet.</span>
          )}
          {ctx.outgoing.map(({ edge, target }) => (
            <Button
              key={edge.id}
              variant="ghost"
              size="sm"
              className="w-full justify-start gap-2 px-2 font-normal"
              disabled={!target}
              onClick={() => target && onNavigate(target.ref)}
            >
              <span className="min-w-[68px] shrink-0 text-left font-mono text-[11px] text-subtle-foreground">
                {edge.predicate}
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1 truncate text-left',
                  target ? 'text-primary' : 'text-[var(--fail)]',
                )}
              >
                {target?.title ?? `${edge.object} (missing)`}
              </span>
            </Button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-[13px]">Backlinks</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1">
          {ctx.incoming.length === 0 && (
            <span className="text-[13px] text-subtle-foreground">Nothing links here.</span>
          )}
          {ctx.incoming.map(({ edge, source }) => (
            <Button
              key={edge.id}
              variant="ghost"
              size="sm"
              className="w-full justify-start gap-2 px-2 font-normal"
              disabled={!source}
              onClick={() => source && onNavigate(source.ref)}
            >
              <span className="min-w-[68px] shrink-0 text-left font-mono text-[11px] text-subtle-foreground">
                {edge.predicate}
              </span>
              <span className="min-w-0 flex-1 truncate text-left text-primary">
                {source?.title ?? edge.subject}
              </span>
            </Button>
          ))}
        </CardContent>
      </Card>

      {ctx.unresolved.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-[13px] text-[var(--fail)]">Unresolved links</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1">
            <p className="m-0 text-xs text-muted-foreground">
              These are referenced but do not exist. That is often a to-do list rather than a
              mistake.
            </p>
            {ctx.unresolved.map((ref) => (
              <div key={ref} className="font-mono text-xs text-[var(--fail)]">
                {ref}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  )
}
