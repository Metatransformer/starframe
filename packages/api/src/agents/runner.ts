import { StarframeError } from '@starframe/core'

/**
 * The closed set of things the studio's chat panel can be told.
 *
 * The panel never branches on which runner produced an event: a CLI child and a
 * provider API look identical from here. That is the whole reason this union
 * exists rather than each runner streaming its own vendor format.
 */
export type ChatEvent =
  | { type: 'start'; agent: string; role: string | null; runner: 'cli' | 'api' }
  /** A chunk of assistant prose. */
  | { type: 'text'; text: string }
  /** The agent called a Starframe tool. In this product these ARE the work. */
  | { type: 'tool'; name: string; summary: string; ok: boolean; denied: boolean }
  /** Named, so the panel can say what happened instead of going blank. */
  | { type: 'error'; code: string; message: string }
  /**
   * Internal: what the run actually cost. Never sent to the browser — it is
   * folded into `done.costUsd` and into the ledger by whoever drains the stream.
   */
  | { type: 'cost'; usd: number }
  | { type: 'done'; ok: boolean; reason: 'end' | 'empty' | 'error' | 'aborted' | 'timeout'; costUsd?: number }

export interface RunContext {
  projectId: string
  role: string | null
  cardId: string | null
  prompt: string
  /**
   * USD this run may spend, or null for uncapped. A CLI child bills its own
   * account, so the cap has to travel with the request or it does not bind.
   */
  budgetUsd: number | null
  /**
   * The game repo, when this project has one.
   *
   * A CLI agent gets this as its working directory. That is a deliberate and
   * asymmetric decision: the in-process runner reaches files only through
   * `RepoFiles`, which refuses `starframe-baseline.json` outright, but a CLI
   * agent brings its own file and shell tools and would route around any rule we
   * only enforced at the MCP layer. What actually governs it is the pre-push
   * gate — a hook it cannot talk its way past. Handing it a temp directory would
   * not have contained it; it would only have stopped it building the game.
   */
  repoPath: string | null
  /** Fires when the browser goes away. A runner must stop everything it started. */
  signal: AbortSignal
}

export interface AgentRunner {
  readonly kind: 'cli' | 'api'
  run(ctx: RunContext): AsyncIterable<ChatEvent>
}

export const agentError = (
  code: string,
  message: string,
  status = 400,
  detail: Record<string, unknown> = {},
): StarframeError => new StarframeError(message, code, status, detail)

/** Ten minutes. Long enough for real work, short enough that a wedged agent is not forever. */
export const RUN_TIMEOUT_MS = 10 * 60 * 1000
