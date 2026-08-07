import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, streamChat, type AgentStatus, type ChatEvent } from '../lib/api.js'
import { useUi } from '../lib/ui.js'

/**
 * The chat bar.
 *
 * It is not a second way to use Starframe — it is the SAME way. Every tool the
 * agent calls here is the tool the MCP server publishes, so what you can ask for
 * in this panel is exactly what you can ask for from Claude Desktop or a
 * terminal. That is why the transcript shows tool calls at all: they are the
 * work, and watching them is how you learn what the thing can do.
 *
 * It also inherits the hat you are wearing, which makes a scope denial visible
 * as an event in a conversation rather than a stack trace in a log.
 */

const WIDTH_KEY = 'starframe.chat.width'
const OPEN_KEY = 'starframe.chat.open'
const MIN_WIDTH = 280
const MAX_WIDTH = 560

type Turn =
  | { kind: 'you'; text: string }
  | { kind: 'agent'; blocks: Block[]; error: string | null; done: boolean }

/**
 * An agent turn is an ORDERED list, not prose plus a list of calls.
 *
 * The order is the information: "I'll read the schema" → reads the schema →
 * "the kinds here are…" → writes. Hoisting every tool call above the prose
 * turns a legible sequence into a wall of calls followed by a summary of calls
 * that already happened.
 */
type Block =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; summary: string; ok: boolean; denied: boolean }

export function ChatPanel({
  pid,
  hat,
  hatLabel,
}: {
  pid: string
  hat: string | null
  hatLabel: string | null
}) {
  const navigate = useNavigate()
  const { toast } = useUi()

  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== '0')
  const [width, setWidth] = useState(() => clamp(Number(localStorage.getItem(WIDTH_KEY)) || 340))
  const [agents, setAgents] = useState<AgentStatus[] | null>(null)
  const [agentKey, setAgentKey] = useState<string | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)

  const abort = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    localStorage.setItem(OPEN_KEY, open ? '1' : '0')
  }, [open])

  useEffect(() => {
    void api
      .agents()
      .then((r) => {
        setAgents(r.agents)
        const usable = r.agents.filter((a) => a.enabled && a.available)
        setAgentKey(usable.find((a) => a.key === r.defaultAgent)?.key ?? usable[0]?.key ?? null)
      })
      .catch(() => setAgents([]))
  }, [])

  // Follow the tail while it writes. Only when already near the bottom, so
  // scrolling up to read something is not fought by the next token.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight
  }, [turns])

  const startDrag = useCallback((down: React.PointerEvent) => {
    down.preventDefault()
    const startX = down.clientX
    const startWidth = Number(localStorage.getItem(WIDTH_KEY)) || 340

    const move = (e: PointerEvent) => {
      const next = clamp(startWidth + (startX - e.clientX))
      setWidth(next)
      localStorage.setItem(WIDTH_KEY, String(next))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }, [])

  const send = async () => {
    const prompt = draft.trim()
    if (!prompt || busy) return

    setDraft('')
    setTurns((t) => [
      ...t,
      { kind: 'you', text: prompt },
      { kind: 'agent', blocks: [], error: null, done: false },
    ])
    setBusy(true)

    const control = new AbortController()
    abort.current = control

    const patch = (fn: (turn: Extract<Turn, { kind: 'agent' }>) => void) => {
      setTurns((all) => {
        const next = [...all]
        const last = next[next.length - 1]
        if (last?.kind !== 'agent') return all
        const copy = { ...last, blocks: [...last.blocks] }
        fn(copy)
        next[next.length - 1] = copy
        return next
      })
    }

    const onEvent = (event: ChatEvent) => {
      if (event.type === 'text') {
        patch((t) => {
          // Deltas from the API runner land in the open text block; a tool call
          // closes it, so the next delta starts a new paragraph in place.
          const last = t.blocks[t.blocks.length - 1]
          if (last?.kind === 'text') t.blocks[t.blocks.length - 1] = { kind: 'text', text: last.text + event.text }
          else t.blocks.push({ kind: 'text', text: event.text })
        })
      }
      if (event.type === 'tool') {
        patch((t) =>
          t.blocks.push({
            kind: 'tool',
            name: event.name,
            summary: event.summary,
            ok: event.ok,
            denied: event.denied,
          }),
        )
      }
      if (event.type === 'error') patch((t) => void (t.error = event.message))
      if (event.type === 'done') {
        patch((t) => {
          t.done = true
          if (!t.error && event.reason === 'empty') {
            t.error = 'the agent finished without saying anything — try asking more specifically'
          }
          if (!t.error && event.reason === 'aborted') t.error = 'stopped'
          if (!t.error && event.reason === 'timeout') t.error = 'the agent ran too long and was stopped'
        })
      }
    }

    try {
      await streamChat(pid, { prompt, agent: agentKey }, onEvent, control.signal)
    } catch (err) {
      if (!control.signal.aborted) {
        const message = err instanceof Error ? err.message : 'the agent could not be started'
        patch((t) => {
          t.error = message
          t.done = true
        })
      }
    } finally {
      patch((t) => void (t.done = true))
      abort.current = null
      setBusy(false)
    }
  }

  const stop = () => {
    abort.current?.abort()
    void api.stopChat(pid).catch(() => undefined)
  }

  if (!open) {
    return (
      <button
        className="chat-stub"
        onClick={() => setOpen(true)}
        title="Open the agent panel"
        aria-label="Open the agent panel"
      >
        <span className={`dot ${busy ? 'working' : 'idle'}`} />
        <span className="chat-stub-label">AGENT</span>
      </button>
    )
  }

  const usable = (agents ?? []).filter((a) => a.enabled && a.available)

  return (
    <aside className="chat" style={{ width }}>
      <div className="chat-grip" onPointerDown={startDrag} title="Drag to resize" />

      <header className="chat-head">
        <span className={`dot ${busy ? 'working' : 'idle'}`} />
        <span className="kicker">Agent</span>
        {hatLabel && <span className="badge">{hatLabel}</span>}
        <span className="spacer" style={{ flex: 1 }} />
        <button className="ghost" onClick={() => setOpen(false)} title="Hide the panel">
          ›
        </button>
      </header>

      <div className="chat-log" ref={scroller}>
        {agents === null && <p className="muted" style={{ padding: 12 }}>Checking for agents…</p>}

        {/* Three empty states, because the three reasons this panel is empty
            need three different next actions. */}
        {agents !== null && usable.length === 0 && (
          <div className="chat-empty stack">
            <h3>No agent yet</h3>
            <p className="dim">
              Install the Claude Code CLI and it is picked up automatically, or add an Anthropic
              API key.
            </p>
            <button className="primary" onClick={() => navigate('/settings')}>
              Open settings
            </button>
          </div>
        )}

        {agents !== null && usable.length > 0 && turns.length === 0 && !hat && (
          <div className="chat-empty stack">
            <h3>Ask for anything in this project</h3>
            <p className="dim">
              “Draft three coastal towns and link them to the main region.” The agent works through
              the same tools you do, so everything it writes lands in the graph.
            </p>
            <p className="muted" style={{ fontSize: 12 }}>
              Wear a hat in the rail to hold it to that role's scope.
            </p>
          </div>
        )}

        {agents !== null && usable.length > 0 && turns.length === 0 && hat && (
          <div className="chat-empty stack">
            <h3>Wearing the {hatLabel} hat</h3>
            <p className="dim">
              The agent inherits it. Anything outside this hat's scope is refused by the database,
              not by the prompt — you will see the denial in the transcript.
            </p>
          </div>
        )}

        {turns.map((turn, i) =>
          turn.kind === 'you' ? (
            <div key={i} className="chat-turn you arrive">
              {turn.text}
            </div>
          ) : (
            <div key={i} className="chat-turn agent arrive">
              {turn.blocks.map((b, j) =>
                b.kind === 'tool' ? (
                  <div
                    key={j}
                    className={`chat-tool mono ${b.denied ? 'denied' : b.ok ? '' : 'failed'}`}
                    title={b.summary}
                  >
                    <span className="chat-tool-name">{b.name}</span>
                    <span className="chat-tool-args">{b.summary}</span>
                  </div>
                ) : (
                  <div key={j} className="chat-text">
                    {b.text.trim()}
                  </div>
                ),
              )}
              {turn.error && <div className="chat-error">{turn.error}</div>}
              {!turn.done && turn.blocks.length === 0 && (
                <span className="muted mono">thinking…</span>
              )}
            </div>
          ),
        )}
      </div>

      <div className="chat-compose">
        <textarea
          value={draft}
          rows={3}
          placeholder={busy ? 'Working…' : 'Ask the agent to do something'}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter is a newline. A panel this narrow is for
            // sentences, not essays.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="chat-actions">
          {usable.length > 1 && (
            <select value={agentKey ?? ''} onChange={(e) => setAgentKey(e.target.value)}>
              {usable.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                  {a.verified ? '' : ' (untested)'}
                </option>
              ))}
            </select>
          )}
          <span style={{ flex: 1 }} />
          {busy ? (
            <button onClick={stop}>Stop</button>
          ) : (
            <button
              className="primary"
              disabled={!draft.trim() || usable.length === 0}
              onClick={() => void send()}
            >
              Send
            </button>
          )}
        </div>
        <button
          className="ghost chat-settings"
          onClick={() => {
            if (usable.length === 0) toast('Add an agent first')
            navigate('/settings')
          }}
        >
          Agents & keys
        </button>
      </div>
    </aside>
  )
}

const clamp = (n: number): number => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(n)))
