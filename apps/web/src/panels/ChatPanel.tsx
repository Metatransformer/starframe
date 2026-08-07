import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { api, streamChat, type AgentStatus, type ChatEvent } from '../lib/api.js'
import { StatusDot, useUi } from '../lib/ui.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

/**
 * The chat bar.
 *
 * It is not a second way to use Starframe — it is the SAME way. Every tool the
 * agent calls here is the tool the MCP server publishes, so what you can ask for
 * in this panel is exactly what you can ask for from Claude Desktop or a
 * terminal. That is why the transcript shows tool calls at all: they are the
 * work, and watching them is how you learn what the thing can do.
 *
 * It also inherits the role you hold, which makes a scope denial visible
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
  role,
  roleLabel,
}: {
  pid: string
  role: string | null
  roleLabel: string | null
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

  // Collapsed: a 32px rail carrying one bit of information — is it running.
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        title="Open the agent panel"
        aria-label="Open the agent panel"
        className="flex w-8 flex-col items-center gap-2.5 border-l border-border bg-card py-3 text-subtle-foreground hover:bg-muted hover:text-foreground"
      >
        <StatusDot status={busy ? 'working' : 'idle'} title={busy ? 'running' : 'idle'} />
        <span className="kicker [writing-mode:vertical-rl]">Agent</span>
      </button>
    )
  }

  const usable = (agents ?? []).filter((a) => a.enabled && a.available)

  return (
    <aside
      className="relative flex min-w-0 flex-col border-l border-border bg-card"
      style={{ width }}
    >
      {/* A hit area wider than the hairline it sits on: a 1px drag target is a
          coordination test, not a control. */}
      <div
        onPointerDown={startDrag}
        title="Drag to resize"
        className="absolute -left-[3px] top-0 bottom-0 z-10 w-[7px] cursor-col-resize hover:bg-gold/40"
      />

      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
        <StatusDot status={busy ? 'working' : 'idle'} title={busy ? 'running' : 'idle'} />
        <span className="kicker">Agent</span>
        {roleLabel && (
          <Badge variant="outline" className="font-normal">
            {roleLabel}
          </Badge>
        )}
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setOpen(false)}
          title="Hide the panel"
          aria-label="Hide the agent panel"
        >
          <ChevronRight />
        </Button>
      </header>

      <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {agents === null && <p className="text-[13px] text-muted-foreground">Checking for agents…</p>}

        {/* Three empty states, because the three reasons this panel is empty
            need three different next actions. */}
        {agents !== null && usable.length === 0 && (
          <Empty title="No agent yet">
            <p className="m-0 text-[13px] text-muted-foreground">
              Install the Claude Code CLI and it is picked up automatically, or add an Anthropic
              API key.
            </p>
            <Button size="sm" onClick={() => navigate('/settings')}>
              Open settings
            </Button>
          </Empty>
        )}

        {agents !== null && usable.length > 0 && turns.length === 0 && !role && (
          <Empty title="Ask for anything in this project">
            <p className="m-0 text-[13px] text-muted-foreground">
              “Draft three coastal towns and link them to the main region.” The agent works through
              the same tools you do, so everything it writes lands in the graph.
            </p>
            <p className="m-0 text-xs text-subtle-foreground">
              Take a role in the rail to hold the agent to that role's scope.
            </p>
          </Empty>
        )}

        {agents !== null && usable.length > 0 && turns.length === 0 && role && (
          <Empty title={`Holding the ${roleLabel} role`}>
            <p className="m-0 text-[13px] text-muted-foreground">
              The agent inherits it. Anything outside this role's scope is refused by the database,
              not by the prompt — you will see the denial in the transcript.
            </p>
          </Empty>
        )}

        {turns.map((turn, i) =>
          turn.kind === 'you' ? (
            <div
              key={i}
              className="arrive max-w-[90%] self-end whitespace-pre-wrap rounded-md border border-border bg-muted px-2.5 py-1.5 text-[13px] leading-relaxed"
            >
              {turn.text}
            </div>
          ) : (
            <div key={i} className="arrive flex flex-col gap-1.5 text-[13px] leading-relaxed">
              {turn.blocks.map((b, j) =>
                b.kind === 'tool' ? (
                  <div
                    key={j}
                    title={b.summary}
                    className={cn(
                      'flex items-baseline gap-2 overflow-hidden rounded-sm border-l-2 bg-background px-2 py-0.5 font-mono text-[11.5px]',
                      // A denial is the role working, so it is marked as information
                      // rather than as a failure — purple is "waiting on a human",
                      // which is exactly what it means.
                      b.denied
                        ? 'border-l-[var(--blocked)] text-[var(--blocked)]'
                        : b.ok
                          ? 'border-l-border-strong text-subtle-foreground'
                          : 'border-l-[var(--fail)] text-subtle-foreground',
                    )}
                  >
                    <span className="shrink-0 text-muted-foreground">{b.name}</span>
                    <span className="truncate">{b.summary}</span>
                  </div>
                ) : (
                  <div key={j} className="whitespace-pre-wrap">
                    {b.text.trim()}
                  </div>
                ),
              )}
              {turn.error && (
                <div className="rounded-sm border-l-2 border-l-[var(--fail)] bg-background px-2 py-0.5 text-xs text-[var(--fail)]">
                  {turn.error}
                </div>
              )}
              {!turn.done && turn.blocks.length === 0 && (
                <span className="font-mono text-xs text-subtle-foreground">thinking…</span>
              )}
            </div>
          ),
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-t border-border p-3">
        <Textarea
          value={draft}
          rows={3}
          placeholder={busy ? 'Working…' : 'Ask the agent to do something'}
          className="min-h-0 resize-y text-[13px]"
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
        <div className="flex items-center gap-2">
          {usable.length > 1 && (
            <Select value={agentKey ?? ''} onValueChange={setAgentKey}>
              <SelectTrigger size="sm" className="w-auto min-w-0 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {usable.map((a) => (
                  <SelectItem key={a.key} value={a.key}>
                    {a.label}
                    {a.verified ? '' : ' (untested)'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <span className="flex-1" />
          {busy ? (
            <Button size="sm" variant="outline" onClick={stop}>
              Stop
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={!draft.trim() || usable.length === 0}
              onClick={() => void send()}
            >
              Send
            </Button>
          )}
        </div>
        <Button
          variant="link"
          size="xs"
          className="h-auto self-start p-0 text-subtle-foreground"
          onClick={() => {
            if (usable.length === 0) toast('Add an agent first')
            navigate('/settings')
          }}
        >
          Agents &amp; keys
        </Button>
      </div>
    </aside>
  )
}

function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-border p-4">
      <h3 className="m-0 text-[13px] font-semibold">{title}</h3>
      {children}
    </div>
  )
}

const clamp = (n: number): number => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(n)))
