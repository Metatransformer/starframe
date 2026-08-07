import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type BoardColumn, type Card } from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'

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
  const [cards, setCards] = useState<Card[]>([])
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

  const claim = async (card: Card) => {
    const res = await attempt(() => api.claimCard(pid, card.id))
    if (res) {
      toast(`Claimed #${card.number}`)
      load()
    }
  }

  const askNext = async (hat: string) => {
    const card = await attempt(() => api.nextCard(pid, hat))
    toast(
      card
        ? `Next for ${hat}: #${card.number} ${card.title}`
        : `Nothing ready for ${hat}`,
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
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>Board</h1>
        <span className="spacer" style={{ flex: 1 }} />
        <select
          value={filterHat ?? ''}
          onChange={(e) => setFilterHat(e.target.value || null)}
          title="Swimlane by hat"
        >
          <option value="">All hats</option>
          {data.hats.map((h) => (
            <option key={h.key} value={h.key}>
              {h.glyph} {h.label}
            </option>
          ))}
        </select>
        {filterHat && (
          <button onClick={() => void askNext(filterHat)} title="The call an agent makes">
            What is next for this hat?
          </button>
        )}
      </div>

      {cards.length === 0 && (
        <EmptyState
          title="Nothing on the board"
          what="Cards are how a human and a fleet of agents share one queue. Each names the hat allowed to do it, so an agent is never offered work it could not legally perform."
          cli="starframe card new 'Concept the waterfront' --hat art-director --budget 2.50"
        />
      )}

      <div className="board">
        {columns.map((col) => {
          const inColumn = visible
            .filter((c) => c.columnKey === col.key)
            .sort((a, b) => a.position - b.position)
          const atLimit = col.wipLimit > 0 && inColumn.length >= col.wipLimit
          return (
            <div
              key={col.key}
              className={`column ${over === col.key ? 'drop-target' : ''}`}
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
              <div className="column-head">
                <div className="row" style={{ gap: 7 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{col.label}</span>
                  <span className="muted mono">{inColumn.length}</span>
                  {col.isReady === 1 && (
                    <span className="tag" title="Agents may claim from here">
                      claimable
                    </span>
                  )}
                </div>
                {col.wipLimit > 0 && (
                  <span className="mono" style={{ color: atLimit ? 'var(--fail)' : 'var(--ink-muted)' }}>
                    wip {inColumn.length}/{col.wipLimit}
                  </span>
                )}
              </div>

              <div className="column-body">
                {inColumn.map((card) => {
                  const hat = hatOf(card.hatKey)
                  const pct = card.budgetUsd > 0 ? (card.spentUsd / card.budgetUsd) * 100 : 0
                  return (
                    <div
                      key={card.id}
                      className="card"
                      draggable
                      onDragStart={() => setDragging(card.id)}
                      onDragEnd={() => setDragging(null)}
                    >
                      <div className="card-title">
                        <span className="mono muted">#{card.number}</span> {card.title}
                      </div>
                      <div className="card-meta">
                        <span className="tag" title={hat?.description}>
                          {hat?.glyph} {hat?.label ?? card.hatKey}
                        </span>
                        {card.claimedBy && (
                          <span className="tag claimed" title={`held by ${card.claimedBy}`}>
                            {card.claimedBy.replace(/^agent:/, '')}
                          </span>
                        )}
                        {card.refs.length > 0 && (
                          <span className="tag" title={card.refs.join('\n')}>
                            {card.refs.length} ref
                          </span>
                        )}
                        <span style={{ flex: 1 }} />
                        {!card.claimedBy && col.isReady === 1 && (
                          <button
                            className="ghost"
                            style={{ fontSize: 11, padding: '1px 5px' }}
                            onClick={() => void claim(card)}
                          >
                            claim
                          </button>
                        )}
                        {card.claimedBy && (
                          <button
                            className="ghost"
                            style={{ fontSize: 11, padding: '1px 5px' }}
                            onClick={() =>
                              void attempt(async () => {
                                await api.releaseCard(pid, card.id)
                                load()
                              })
                            }
                          >
                            release
                          </button>
                        )}
                      </div>
                      {card.budgetUsd > 0 && (
                        <div className="budget" title={`$${card.spentUsd} of $${card.budgetUsd}`}>
                          <i
                            className={pct > 100 ? 'over' : ''}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}

                {adding === col.key ? (
                  <div className="stack" style={{ gap: 6 }}>
                    <input
                      autoFocus
                      placeholder="Card title"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void add(col.key)
                        if (e.key === 'Escape') setAdding(null)
                      }}
                    />
                    <select value={hatKey} onChange={(e) => setHatKey(e.target.value)}>
                      {data.hats.map((h) => (
                        <option key={h.key} value={h.key}>
                          {h.glyph} {h.label}
                        </option>
                      ))}
                    </select>
                    <div className="row">
                      <button className="primary" onClick={() => void add(col.key)}>
                        Add
                      </button>
                      <button className="ghost" onClick={() => setAdding(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    className="ghost"
                    style={{ textAlign: 'left', fontSize: 12 }}
                    onClick={() => setAdding(col.key)}
                  >
                    + card
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
