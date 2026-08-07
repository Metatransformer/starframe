import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
import type { WorkspaceData } from '../App.js'
import { api, type BoardColumn, type Card as CardRecord, type RefContext } from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'
import { Markdown, RefChip, useRefs } from '../lib/refs.js'
import { RefPicker } from '../lib/RefPicker.js'
import { Editor } from '../lib/Editor.js'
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
import { cn } from '@/lib/utils'

/** Radix reserves '' for "nothing chosen", so the all-roles option needs a key. */
const ALL_ROLES = '__all__'

/**
 * The board. Where roles meet.
 *
 * Columns are data rather than an enum, so a project can declare whatever
 * workflow it runs. Cards carry the four things that make an agent loop
 * controlled instead of open-ended: a named role, a reference bar of real
 * things, a termination gate, and a budget cap.
 *
 * A card is addressable as `card:412`, so writing `#412` in any page links to
 * it and the card learns which pages talk about it — the wiki and the board are
 * one graph with two views, not two apps with a foreign key.
 */
export function BoardModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [params, setParams] = useSearchParams()
  const openRef = params.get('ref') ?? ''

  const [columns, setColumns] = useState<BoardColumn[]>([])
  const [cards, setCards] = useState<CardRecord[]>([])
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [roleKey, setRoleKey] = useState('')
  const [filterRole, setFilterRole] = useState<string | null>(null)

  const load = useCallback(
    () =>
      void attempt(async () => {
        const board = await api.board(pid)
        setColumns(board.columns)
        setCards(board.cards)
      }),
    [pid, attempt],
  )

  useEffect(load, [load])
  useEffect(() => {
    setRoleKey(data.roles[0]?.key ?? '')
  }, [data.roles])

  const move = async (cardId: string, columnKey: string) => {
    const card = cards.find((c) => c.id === cardId)
    if (!card || card.columnKey === columnKey) return
    // Optimistic, then reconciled. A WIP limit rejection snaps it back, which is
    // the honest outcome rather than a card that looks moved and is not.
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, columnKey } : c)))
    const saved = await attempt(() => api.moveCard(pid, cardId, columnKey))
    if (!saved) load()
  }

  const add = async (columnKey: string) => {
    if (!title.trim() || !roleKey) return
    const card = await attempt(() =>
      api.createCard(pid, { title: title.trim(), roleKey, columnKey }),
    )
    if (card) {
      setTitle('')
      setAdding(null)
      load()
      data.reload()
    }
  }

  const claim = async (card: CardRecord) => {
    const res = await attempt(() => api.claimCard(pid, card.id))
    if (res) {
      toast(`Claimed #${card.number}`)
      load()
      data.reload()
    }
  }

  const askNext = async (role: string) => {
    const card = await attempt(() => api.nextCard(pid, role))
    toast(card ? `Next for ${role}: #${card.number} ${card.title}` : `Nothing ready for ${role}`)
  }

  const visible = filterRole ? cards.filter((c) => c.roleKey === filterRole) : cards
  const roleOf = (key: string) => data.roles.find((r) => r.key === key)
  const openCard = cards.find((c) => `card:${c.number}` === openRef) ?? null

  if (columns.length === 0) {
    return (
      <EmptyState
        title="No columns declared"
        what="A board's columns are project data, not a fixed workflow. Declare the ones your team actually uses."
        cli="starframe board columns backlog ready doing review done"
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h1>Board</h1>
        <span className="flex-1" />
        <Select
          value={filterRole ?? ALL_ROLES}
          onValueChange={(v) => setFilterRole(v === ALL_ROLES ? null : v)}
        >
          <SelectTrigger size="sm" className="w-[190px]" title="Swimlane by role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_ROLES}>All roles</SelectItem>
            {data.roles.map((r) => (
              <SelectItem key={r.key} value={r.key}>
                {r.glyph} {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filterRole && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void askNext(filterRole)}
            title="The call an agent makes"
          >
            What is next for this role?
          </Button>
        )}
      </div>

      {cards.length === 0 && (
        <EmptyState
          title="Nothing on the board"
          what="Cards are how a human and a fleet of agents share one queue. Each names the role allowed to do it, so an agent is never offered work it could not legally perform."
          cli="starframe card new 'Concept the waterfront' --role art-director --budget 2.50"
        />
      )}

      <div className="flex items-start gap-3 overflow-x-auto pb-2">
        {columns.map((col) => {
          const inColumn = visible
            .filter((c) => c.columnKey === col.key)
            .sort((a, b) => a.position - b.position)
          const atLimit = col.wipLimit > 0 && inColumn.length >= col.wipLimit
          return (
            <div
              key={col.key}
              className={cn(
                'bg-card flex w-[248px] shrink-0 flex-col gap-2 rounded-md border p-2 transition-colors',
                over === col.key ? 'border-primary' : 'border-border',
              )}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(col.key)
              }}
              onDragLeave={() => setOver((v) => (v === col.key ? null : v))}
              onDrop={() => {
                setOver(null)
                if (dragging) void move(dragging, col.key)
                setDragging(null)
              }}
            >
              <div className="flex items-center gap-1.5 px-0.5">
                <span className="text-[13px] font-semibold">{col.label}</span>
                <span className="tabular text-subtle-foreground font-mono text-[11px]">
                  {inColumn.length}
                </span>
                {col.isReady === 1 && (
                  <Badge variant="outline" className="font-normal" title="Agents may claim from here">
                    claimable
                  </Badge>
                )}
                <span className="flex-1" />
                {col.wipLimit > 0 && (
                  <span
                    className={cn(
                      'tabular font-mono text-[11px]',
                      atLimit ? 'text-[var(--fail)]' : 'text-subtle-foreground',
                    )}
                  >
                    wip {inColumn.length}/{col.wipLimit}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {inColumn.map((card) => {
                  const role = roleOf(card.roleKey)
                  const pct = card.budgetUsd > 0 ? (card.spentUsd / card.budgetUsd) * 100 : 0
                  return (
                    <div
                      key={card.id}
                      className="bg-background border-border hover:border-border-strong flex cursor-pointer flex-col gap-1.5 rounded-md border p-2"
                      draggable
                      onDragStart={() => setDragging(card.id)}
                      onDragEnd={() => setDragging(null)}
                      onClick={() => setParams({ ref: `card:${card.number}` })}
                    >
                      <div className="text-[13px] leading-snug">
                        <span className="tabular text-subtle-foreground font-mono">
                          #{card.number}
                        </span>{' '}
                        {card.title}
                      </div>

                      {card.refs.length > 0 && (
                        <div
                          className="flex flex-wrap items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {card.refs.slice(0, 3).map((ref) => (
                            <RefChip key={ref} refId={ref} />
                          ))}
                          {card.refs.length > 3 && (
                            <span className="text-subtle-foreground font-mono text-[11px]">
                              +{card.refs.length - 3}
                            </span>
                          )}
                        </div>
                      )}

                      <div
                        className="flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Badge variant="outline" className="font-normal" title={role?.description}>
                          {role?.glyph} {role?.label ?? card.roleKey}
                        </Badge>
                        {card.claimedBy && (
                          <Badge
                            variant="outline"
                            className="border-[var(--working)]/50 font-normal"
                            title={`held by ${card.claimedBy}`}
                          >
                            {card.claimedBy.replace(/^agent:/, '')}
                          </Badge>
                        )}
                        <span className="flex-1" />
                        {!card.claimedBy && col.isReady === 1 && (
                          <Button variant="ghost" size="xs" onClick={() => void claim(card)}>
                            claim
                          </Button>
                        )}
                        {card.claimedBy && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() =>
                              void attempt(async () => {
                                await api.releaseCard(pid, card.id)
                                load()
                              })
                            }
                          >
                            release
                          </Button>
                        )}
                      </div>

                      {card.budgetUsd > 0 && (
                        <div
                          className="bg-muted h-[3px] w-full overflow-hidden rounded-full"
                          title={`$${card.spentUsd} of $${card.budgetUsd}`}
                        >
                          <span
                            className="block h-full"
                            style={{
                              width: `${Math.min(100, pct)}%`,
                              // Over budget is a failure state, not a warning tint.
                              background: pct > 100 ? 'var(--fail)' : 'var(--working)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}

                {adding === col.key ? (
                  <div className="flex flex-col gap-1.5">
                    <Input
                      size="sm"
                      autoFocus
                      placeholder="Card title"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void add(col.key)
                        if (e.key === 'Escape') setAdding(null)
                      }}
                    />
                    <Select value={roleKey} onValueChange={setRoleKey}>
                      <SelectTrigger size="sm" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {data.roles.map((r) => (
                          <SelectItem key={r.key} value={r.key}>
                            {r.glyph} {r.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex gap-1.5">
                      <Button size="sm" onClick={() => void add(col.key)}>
                        Add
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setAdding(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground w-full justify-start font-normal"
                    onClick={() => setAdding(col.key)}
                  >
                    <Plus />
                    card
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {openCard && (
        <CardDrawer
          pid={pid}
          card={openCard}
          data={data}
          onClose={() => setParams({})}
          onChanged={() => {
            load()
            data.reload()
          }}
        />
      )}
    </div>
  )
}

/**
 * A card, opened.
 *
 * The reference bar and the backlink list are the same machinery the wiki uses,
 * pointed at a `card:` ref. That is the whole payoff of one address space: this
 * screen did not need a board-specific linking feature.
 */
function CardDrawer({
  pid,
  card,
  data,
  onClose,
  onChanged,
}: {
  pid: string
  card: CardRecord
  data: WorkspaceData
  onClose: () => void
  onChanged: () => void
}) {
  const { attempt, toast } = useUi()
  const refs = useRefs()
  const [context, setContext] = useState<RefContext | null>(null)
  const [body, setBody] = useState(card.body)
  const [refList, setRefList] = useState<string[]>(card.refs)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    void attempt(async () => setContext(await api.object(pid, `card:${card.number}`)))
  }, [pid, card.number, attempt])

  const save = async () => {
    const saved = await attempt(() => api.updateCard(pid, card.id, { body, refs: refList }))
    if (!saved) return
    toast(`#${card.number} saved`)
    setEditing(false)
    refs.invalidate()
    onChanged()
    setContext(await api.object(pid, `card:${card.number}`))
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={onClose}>
      <div
        className="bg-background border-border arrive flex h-full w-[min(640px,94vw)] flex-col gap-4 overflow-y-auto border-l p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h2>
              <span className="tabular text-subtle-foreground font-mono">#{card.number}</span>{' '}
              {card.title}
            </h2>
            <span className="flex-1" />
            {editing ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditing(false)
                    setBody(card.body)
                    setRefList(card.refs)
                  }}
                >
                  Cancel
                </Button>
                <Button size="sm" onClick={() => void save()}>
                  Save
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
              <X />
            </Button>
          </div>
          <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
            <code className="text-subtle-foreground font-mono">card:{card.number}</code>
            <Badge variant="outline">
              {data.roles.find((r) => r.key === card.roleKey)?.label ?? card.roleKey}
            </Badge>
            <span>{card.columnKey}</span>
            {card.claimedBy && (
              <Badge variant="outline" className="border-[var(--working)]/50">
                held by {card.claimedBy}
              </Badge>
            )}
          </div>
        </header>

        <section className="border-border bg-card rounded-md border p-2.5">
          <div className="kicker pb-2">Reference bar — what done looks like</div>
          {editing ? (
            <RefPicker pid={pid} value={refList} many onChange={(v) => setRefList(v as string[])} />
          ) : refList.length === 0 ? (
            <p className="text-muted-foreground m-0 text-[13px]">
              Nothing cited. A card whose definition of done points at real pages is a card an
              agent can finish without asking.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {refList.map((ref) => (
                <RefChip key={ref} refId={ref} />
              ))}
            </div>
          )}
        </section>

        {editing ? (
          <Editor pid={pid} value={body} onChange={setBody} onSave={() => void save()} rows={12} />
        ) : body.trim() ? (
          <Markdown source={body} projectId={pid} />
        ) : (
          <p className="text-muted-foreground m-0 text-[13px]">
            No description. Write <code className="bg-muted rounded-sm px-1 font-mono">#412</code>{' '}
            or <code className="bg-muted rounded-sm px-1 font-mono">[[a ref]]</code> in one and it
            links.
          </p>
        )}

        {context && context.incoming.length > 0 && (
          <section className="border-border bg-card rounded-md border p-2.5">
            <div className="kicker pb-2">Referenced by {context.incoming.length}</div>
            <div className="flex flex-col gap-1.5">
              {context.incoming.map(({ link, source }) => (
                <div key={link.id} className="flex min-w-0 items-center gap-1.5">
                  <span className="text-subtle-foreground shrink-0 font-mono text-[11px]">
                    {context.vocabulary[link.relation]?.inverseLabel ?? link.relation}
                  </span>
                  <RefChip refId={source?.ref ?? link.from} />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
