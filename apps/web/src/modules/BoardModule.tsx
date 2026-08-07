import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type BoardColumn, type Card as CardRecord } from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'
import { Cartridge } from '@/components/cartridge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

const ALL_HATS = '__all__'

/**
 * The board. Where hats meet.
 *
 * Columns are data rather than an enum, so a project can declare whatever
 * workflow it runs. Cards carry the four things that make an agent loop
 * controlled instead of open-ended: a named hat, a reference bar of real nodes,
 * a termination gate, and a budget cap.
 */
export function BoardModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [columns, setColumns] = useState<BoardColumn[]>([])
  const [cards, setCards] = useState<CardRecord[]>([])
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [hatKey, setHatKey] = useState('')
  const [filterHat, setFilterHat] = useState<string | null>(null)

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
    setHatKey(data.hats[0]?.key ?? '')
  }, [data.hats])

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
    if (!title.trim() || !hatKey) return
    const card = await attempt(() =>
      api.createCard(pid, { title: title.trim(), hatKey, columnKey }),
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
    }
  }

  const askNext = async (hat: string) => {
    const card = await attempt(() => api.nextCard(pid, hat))
    toast(
      card ? `Next for ${hat}: #${card.number} ${card.title}` : `Nothing ready for ${hat}`,
    )
  }

  const visible = filterHat ? cards.filter((c) => c.hatKey === filterHat) : cards
  const hatOf = (key: string) => data.hats.find((h) => h.key === key)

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
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2">
        <h1>Board</h1>
        <span className="flex-1" />
        <Select
          value={filterHat ?? ALL_HATS}
          onValueChange={(v) => setFilterHat(v === ALL_HATS ? null : v)}
        >
          <SelectTrigger size="sm" className="w-[180px]" title="Swimlane by hat">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_HATS}>All hats</SelectItem>
            {data.hats.map((h) => (
              <SelectItem key={h.key} value={h.key}>
                {h.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filterHat && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void askNext(filterHat)}
            title="The call an agent makes"
          >
            What is next for this hat?
          </Button>
        )}
      </div>

      {cards.length === 0 && (
        <EmptyState
          title="Nothing on the board"
          what="Cards are how a human and a fleet of agents share one queue. Each names the hat allowed to do it, so an agent is never offered work it could not legally perform."
          cli="starframe card new 'Concept the waterfront' --hat art-director --budget 2.50"
        />
      )}

      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-1">
        {columns.map((col) => {
          const inColumn = visible
            .filter((c) => c.columnKey === col.key)
            .sort((a, b) => a.position - b.position)
          const atLimit = col.wipLimit > 0 && inColumn.length >= col.wipLimit
          return (
            <div
              key={col.key}
              className={cn(
                'flex w-[262px] shrink-0 flex-col rounded-md border border-border bg-card',
                over === col.key && 'border-primary',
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
              <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
                <span className="text-[13px] font-semibold">{col.label}</span>
                <span className="tabular font-mono text-[11px] text-subtle-foreground">
                  {inColumn.length}
                </span>
                {col.isReady === 1 && (
                  <Badge variant="secondary" title="Agents may claim from here">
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

              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
                {inColumn.map((card) => {
                  const hat = hatOf(card.hatKey)
                  const pct = card.budgetUsd > 0 ? (card.spentUsd / card.budgetUsd) * 100 : 0
                  return (
                    <Card
                      key={card.id}
                      className="cursor-grab gap-2 rounded-md border-border bg-background p-2.5 shadow-none active:cursor-grabbing"
                      draggable
                      onDragStart={() => setDragging(card.id)}
                      onDragEnd={() => setDragging(null)}
                    >
                      <div className="text-[13px] leading-snug">
                        <span className="tabular font-mono text-subtle-foreground">
                          #{card.number}
                        </span>{' '}
                        {card.title}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="gap-1" title={hat?.description}>
                          <Cartridge name={card.hatKey} glyph={hat?.glyph} size={11} />
                          {hat?.label ?? card.hatKey}
                        </Badge>
                        {card.claimedBy && (
                          <Badge
                            variant="outline"
                            className="border-[var(--working)] text-[var(--working)]"
                            title={`held by ${card.claimedBy}`}
                          >
                            {card.claimedBy.replace(/^agent:/, '')}
                          </Badge>
                        )}
                        {card.refs.length > 0 && (
                          <Badge variant="secondary" title={card.refs.join('\n')}>
                            {card.refs.length} ref
                          </Badge>
                        )}
                        <span className="flex-1" />
                        {!card.claimedBy && col.isReady === 1 && (
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-muted-foreground"
                            onClick={() => void claim(card)}
                          >
                            claim
                          </Button>
                        )}
                        {card.claimedBy && (
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-muted-foreground"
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
                          className="h-[3px] w-full overflow-hidden rounded-full bg-muted"
                          title={`$${card.spentUsd} of $${card.budgetUsd}`}
                        >
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.min(100, pct)}%`,
                              background: pct > 100 ? 'var(--fail)' : 'var(--muted-foreground)',
                            }}
                          />
                        </div>
                      )}
                    </Card>
                  )
                })}

                {adding === col.key ? (
                  <div className="flex flex-col gap-1.5">
                    <Input
                      autoFocus
                      size="sm"
                      placeholder="Card title"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void add(col.key)
                        if (e.key === 'Escape') setAdding(null)
                      }}
                    />
                    <Select value={hatKey} onValueChange={setHatKey}>
                      <SelectTrigger size="sm" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {data.hats.map((h) => (
                          <SelectItem key={h.key} value={h.key}>
                            {h.label}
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
                    className="justify-start px-2 font-normal text-subtle-foreground"
                    onClick={() => setAdding(col.key)}
                  >
                    + card
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
