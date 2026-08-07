import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { WorkspaceData } from '../App.js'
import { api, type BoardColumn, type Card, type RefContext } from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'
import { Markdown, RefChip, useRefs } from '../lib/refs.js'
import { RefPicker } from '../lib/RefPicker.js'
import { Editor } from '../lib/Editor.js'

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
  const [cards, setCards] = useState<Card[]>([])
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
    const card = await attempt(() => api.createCard(pid, { title: title.trim(), roleKey, columnKey }))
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
        cli="gamestack board columns backlog ready doing review done"
      />
    )
  }

  return (
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>Board</h1>
        <span className="spacer" style={{ flex: 1 }} />
        <select
          value={filterRole ?? ''}
          onChange={(e) => setFilterRole(e.target.value || null)}
          title="Swimlane by role"
        >
          <option value="">All roles</option>
          {data.roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.glyph} {r.label}
            </option>
          ))}
        </select>
        {filterRole && (
          <button onClick={() => void askNext(filterRole)} title="The call an agent makes">
            What is next for this role?
          </button>
        )}
      </div>

      {cards.length === 0 && (
        <EmptyState
          title="Nothing on the board"
          what="Cards are how a human and a fleet of agents share one queue. Each names the role allowed to do it, so an agent is never offered work it could not legally perform."
          cli="gamestack card new 'Concept the waterfront' --role art-director --budget 2.50"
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
                    <span className="tag" title="Agents may claim from here">claimable</span>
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
                  const role = roleOf(card.roleKey)
                  const pct = card.budgetUsd > 0 ? (card.spentUsd / card.budgetUsd) * 100 : 0
                  return (
                    <div
                      key={card.id}
                      className="card"
                      draggable
                      onDragStart={() => setDragging(card.id)}
                      onDragEnd={() => setDragging(null)}
                      onClick={() => setParams({ ref: `card:${card.number}` })}
                    >
                      <div className="card-title">
                        <span className="mono muted">#{card.number}</span> {card.title}
                      </div>
                      {card.refs.length > 0 && (
                        <div className="card-refs" onClick={(e) => e.stopPropagation()}>
                          {card.refs.slice(0, 3).map((ref) => (
                            <RefChip key={ref} refId={ref} />
                          ))}
                          {card.refs.length > 3 && (
                            <span className="muted mono">+{card.refs.length - 3}</span>
                          )}
                        </div>
                      )}
                      <div className="card-meta" onClick={(e) => e.stopPropagation()}>
                        <span className="tag" title={role?.description}>
                          {role?.glyph} {role?.label ?? card.roleKey}
                        </span>
                        {card.claimedBy && (
                          <span className="tag claimed" title={`held by ${card.claimedBy}`}>
                            {card.claimedBy.replace(/^agent:/, '')}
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
                          <i className={pct > 100 ? 'over' : ''} style={{ width: `${Math.min(100, pct)}%` }} />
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
                    <select value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>
                      {data.roles.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.glyph} {r.label}
                        </option>
                      ))}
                    </select>
                    <div className="row">
                      <button className="primary" onClick={() => void add(col.key)}>Add</button>
                      <button className="ghost" onClick={() => setAdding(null)}>Cancel</button>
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
  card: Card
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
    <div className="scrim" onClick={onClose}>
      <div className="drawer arrive" onClick={(e) => e.stopPropagation()}>
        <header className="page-head">
          <div className="page-title-row">
            <h2 className="page-title">
              <span className="mono muted">#{card.number}</span> {card.title}
            </h2>
            <span className="spacer" />
            {editing ? (
              <>
                <button className="ghost" onClick={() => { setEditing(false); setBody(card.body); setRefList(card.refs) }}>
                  Cancel
                </button>
                <button className="primary" onClick={() => void save()}>Save</button>
              </>
            ) : (
              <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
            )}
            <button className="ghost" onClick={onClose}>✕</button>
          </div>
          <div className="page-meta">
            <code className="muted">card:{card.number}</code>
            <span className="badge">
              {data.roles.find((r) => r.key === card.roleKey)?.label ?? card.roleKey}
            </span>
            <span className="dim">{card.columnKey}</span>
            {card.claimedBy && <span className="badge">held by {card.claimedBy}</span>}
          </div>
        </header>

        <div className="panel">
          <div className="kicker panel-head">Reference bar — what done looks like</div>
          {editing ? (
            <div style={{ padding: 10 }}>
              <RefPicker pid={pid} value={refList} many onChange={(v) => setRefList(v as string[])} />
            </div>
          ) : refList.length === 0 ? (
            <p className="dim" style={{ padding: '0 10px 10px' }}>
              Nothing cited. A card whose definition of done points at real pages is a card an
              agent can finish without asking.
            </p>
          ) : (
            <div className="chips" style={{ padding: 10 }}>
              {refList.map((ref) => (
                <RefChip key={ref} refId={ref} />
              ))}
            </div>
          )}
        </div>

        {editing ? (
          <Editor pid={pid} value={body} onChange={setBody} onSave={() => void save()} rows={12} />
        ) : body.trim() ? (
          <Markdown source={body} projectId={pid} />
        ) : (
          <p className="dim">No description. Write <code>#412</code> or <code>[[a ref]]</code> in one and it links.</p>
        )}

        {context && context.incoming.length > 0 && (
          <div className="panel">
            <div className="kicker panel-head">Referenced by {context.incoming.length}</div>
            <div className="link-list">
              {context.incoming.map(({ link, source }) => (
                <div key={link.id} className="link-row">
                  <span className="muted mono">
                    {context.vocabulary[link.relation]?.inverseLabel ?? link.relation}
                  </span>
                  <RefChip refId={source?.ref ?? link.from} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
