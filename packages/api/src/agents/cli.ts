import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { CliAgentConfig } from './config.js'
import { agentError, RUN_TIMEOUT_MS, type AgentRunner, type ChatEvent, type RunContext } from './runner.js'

/**
 * Runs a coding agent that already exists on this machine.
 *
 * The trade this makes: we never write an agent loop, never handle context
 * windows, never own retries — and in exchange we accept a child process. The
 * child is the entire security surface of this feature, so every decision below
 * is about narrowing it:
 *
 *   • argv comes from server-side config, never from the request. There is no
 *     path from a POST body to `spawn`.
 *   • `shell: false`, so nothing in the prompt is ever interpreted by a shell.
 *   • the cwd is a fresh empty temp directory, not the user's project or home.
 *   • the child's own filesystem and shell tools are denied by the configured
 *     args; a role governs the wiki, and only the wiki.
 *   • it is killed on disconnect, on shutdown, and on a wall clock.
 */
export class CliRunner implements AgentRunner {
  readonly kind = 'cli' as const

  constructor(
    private readonly agent: CliAgentConfig,
    private readonly mcpEntry: McpEntry,
  ) {}

  async *run(ctx: RunContext): AsyncIterable<ChatEvent> {
    const bin = whichSync(this.agent.command)
    if (!bin) {
      throw agentError(
        'agent_unavailable',
        `"${this.agent.command}" is not installed or not on this server's PATH`,
        409,
        { command: this.agent.command },
      )
    }

    // Its own directory, containing nothing. A Starframe project is rows in a
    // database, not a folder, so there is no "project directory" to hand over
    // — and handing over the repo or $HOME by default would be a choice nobody
    // asked for.
    const workdir = mkdtempSync(join(tmpdir(), 'starframe-agent-'))

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      STARFRAME_PROJECT: ctx.projectId,
      STARFRAME_ACTOR: ctx.role ? `agent:${ctx.role}` : 'agent:chat',
      ...(ctx.role ? { STARFRAME_ROLE: ctx.role } : {}),
      ...(ctx.cardId ? { STARFRAME_CARD: ctx.cardId } : {}),
    }

    const args = this.agent.args.map((a) => (a === '{prompt}' ? ctx.prompt : a))
    // Appended rather than merged into `args`, so a user editing the command
    // line in config cannot accidentally drop the MCP wiring or the spend cap.
    const finalArgs = [...args, ...this.mcpArgs(ctx), ...this.budgetArgs(ctx)]

    yield { type: 'start', agent: this.agent.key, role: ctx.role, runner: 'cli' }

    let child: ChildProcess
    try {
      child = spawn(bin, finalArgs, {
        cwd: workdir,
        env,
        shell: false,
        // Its own process group, so killing it takes its children too. An agent
        // that spawns a subprocess and is killed by pid alone leaves the
        // grandchild running with a database handle open.
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      rmSync(workdir, { recursive: true, force: true })
      throw agentError(
        'agent_spawn_failed',
        err instanceof Error ? err.message : String(err),
        500,
      )
    }

    const events: ChatEvent[] = []
    let resolveNext: (() => void) | null = null
    const push = (e: ChatEvent): void => {
      events.push(e)
      resolveNext?.()
      resolveNext = null
    }

    let finished = false
    let sawOutput = false
    let lastStderr = ''
    const parser = makeParser(this.agent.stream, push, () => {
      sawOutput = true
    })

    child.stdout?.on('data', (d: Buffer) => parser.feed(d.toString()))
    child.stderr?.on('data', (d: Buffer) => {
      const text = d.toString().trim()
      if (text) lastStderr = text.split('\n').at(-1) ?? text
    })

    let reason: 'end' | 'empty' | 'error' | 'aborted' | 'timeout' = 'end'
    let costUsd = 0

    const stop = (): void => {
      if (child.exitCode !== null || child.signalCode !== null) return
      try {
        if (process.platform === 'win32') {
          // Negative pids are POSIX-only; on Windows the tree is killed by name.
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
        } else if (child.pid) {
          process.kill(-child.pid, 'SIGTERM')
        }
      } catch {
        // Already gone between the check and the signal. Nothing to do.
      }
    }

    const onAbort = (): void => {
      if (finished) return
      reason = 'aborted'
      stop()
    }
    ctx.signal.addEventListener('abort', onAbort, { once: true })

    const timer = setTimeout(() => {
      if (finished) return
      reason = 'timeout'
      push({
        type: 'error',
        code: 'agent_timeout',
        message: `the agent ran for ${RUN_TIMEOUT_MS / 60000} minutes and was stopped`,
      })
      stop()
    }, RUN_TIMEOUT_MS)

    const exited = new Promise<number | null>((res) => {
      child.once('close', (code) => res(code))
      child.once('error', (err) => {
        push({ type: 'error', code: 'agent_spawn_failed', message: err.message })
        res(null)
      })
    })
    void exited.then(() => {
      finished = true
      resolveNext?.()
      resolveNext = null
    })

    try {
      // Drain as events arrive; the promise race is what keeps this from
      // spinning while the child is quiet.
      while (!finished || events.length > 0) {
        if (events.length === 0) {
          await Promise.race([
            new Promise<void>((res) => {
              resolveNext = res
            }),
            exited,
          ])
          continue
        }
        const next = events.shift() as ChatEvent
        if (next.type === 'cost') {
          costUsd = next.usd
          continue
        }
        yield next
      }

      const code = await exited
      parser.flush()
      while (events.length > 0) {
        const next = events.shift() as ChatEvent
        if (next.type === 'cost') {
          costUsd = next.usd
          continue
        }
        yield next
      }

      if (reason === 'end' && code !== 0 && code !== null) {
        yield {
          type: 'error',
          code: 'agent_exit_nonzero',
          message: lastStderr || `${this.agent.command} exited with code ${code}`,
        }
        reason = 'error'
      }
      // An agent that exits clean having said nothing is a real outcome and a
      // confusing one. Naming it beats an empty bubble the user has to guess at.
      if (reason === 'end' && !sawOutput) reason = 'empty'

      yield { type: 'done', ok: reason === 'end', reason, costUsd: costUsd || undefined }
    } finally {
      clearTimeout(timer)
      ctx.signal.removeEventListener('abort', onAbort)
      stop()
      rmSync(workdir, { recursive: true, force: true })
    }
  }

  /**
   * The role's remaining daily budget, as a hard ceiling on the child.
   *
   * This is the only lever there is: a CLI agent bills its own account, so we
   * cannot meter it from outside. `--max-budget-usd` is the CLI enforcing our
   * number for us, which is worth more than an unenforced policy.
   */
  private budgetArgs(ctx: RunContext): string[] {
    if (ctx.budgetUsd === null || this.agent.budgetFlag === 'none') return []
    // Rounded up: a cap of $0.004 rejects work that costs a tenth of a cent.
    const cap = Math.max(0.01, Math.round(ctx.budgetUsd * 100) / 100)
    return ['--max-budget-usd', String(cap)]
  }

  /** How this particular CLI is told where Starframe's MCP server is. */
  private mcpArgs(ctx: RunContext): string[] {
    if (this.agent.mcp === 'none') return []

    const server = {
      command: this.mcpEntry.command,
      args: this.mcpEntry.args,
      env: {
        STARFRAME_PROJECT: ctx.projectId,
        STARFRAME_ACTOR: ctx.role ? `agent:${ctx.role}` : 'agent:chat',
        ...(ctx.role ? { STARFRAME_ROLE: ctx.role } : {}),
        ...(ctx.cardId ? { STARFRAME_CARD: ctx.cardId } : {}),
        ...(process.env.STARFRAME_DB ? { STARFRAME_DB: process.env.STARFRAME_DB } : {}),
        ...(process.env.DATABASE_URL ? { DATABASE_URL: process.env.DATABASE_URL } : {}),
      },
    }

    if (this.agent.mcp === 'claude-mcp-config') {
      // Passed inline rather than as a temp file: one fewer thing to clean up,
      // and nothing on disk that names the database path.
      return ['--mcp-config', JSON.stringify({ mcpServers: { starframe: server } })]
    }

    // codex reads TOML; `-c` takes a dotted path and a TOML value.
    const toml = `{command=${JSON.stringify(server.command)},args=[${server.args
      .map((a) => JSON.stringify(a))
      .join(',')}],env={${Object.entries(server.env)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(',')}}}`
    return ['-c', `mcp_servers.starframe=${toml}`]
  }
}

export interface McpEntry {
  command: string
  args: string[]
}

/**
 * How to launch Starframe's own MCP server.
 *
 * Prefers the bundle, because an MCP client should not need pnpm, a workspace
 * or a TypeScript loader to start it. Falls back to tsx in a dev checkout where
 * the bundle has not been built yet.
 */
export function resolveMcpEntry(): McpEntry | null {
  const here = fileURLToPath(new URL('.', import.meta.url))
  // From packages/api/src/agents (dev) or packages/api/dist (bundled).
  const roots = [
    resolve(here, '../../../mcp'),
    resolve(here, '../../mcp'),
    resolve(here, '../../../../packages/mcp'),
  ]

  for (const root of roots) {
    const bundled = join(root, 'dist', 'server.mjs')
    if (existsSync(bundled)) return { command: process.execPath, args: [bundled] }
  }

  for (const root of roots) {
    const source = join(root, 'src', 'bin.ts')
    if (!existsSync(source)) continue
    const tsx = findTsx(root)
    if (tsx) {
      // The root tsconfig is the one carrying experimentalDecorators, which
      // TypeORM's entities need; the per-package one does not cover them.
      return { command: tsx, args: ['--tsconfig', resolve(root, '../../tsconfig.json'), source] }
    }
  }
  return null
}

function findTsx(from: string): string | null {
  let dir = from
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, 'node_modules', '.bin', 'tsx')
    if (existsSync(candidate)) return candidate
    dir = resolve(dir, '..')
  }
  return null
}

/** PATH lookup without a shell. `which` in a shell is how argv injection starts. */
export function whichSync(command: string): string | null {
  if (command.includes('/') || command.includes('\\')) {
    return existsSync(command) ? command : null
  }
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    for (const ext of exts) {
      const candidate = join(dir, command + ext)
      try {
        accessSync(candidate, constants.X_OK)
        return candidate
      } catch {
        // Not here, or not executable. Keep looking.
      }
    }
  }
  return null
}

interface Parser {
  feed(chunk: string): void
  flush(): void
}

function makeParser(
  mode: CliAgentConfig['stream'],
  push: (e: ChatEvent) => void,
  sawOutput: () => void,
): Parser {
  if (mode !== 'claude-stream-json') {
    return {
      feed(chunk) {
        if (!chunk) return
        sawOutput()
        push({ type: 'text', text: chunk })
      },
      flush() {},
    }
  }

  let buf = ''
  // tool_use id -> tool name. A tool_result arrives in a later frame carrying
  // only the id, and a row labelled "result: unknown kind" tells the reader
  // nothing about WHICH call failed.
  const names = new Map<string, string>()
  const handle = (line: string): void => {
    if (!line.trim()) return
    let msg: unknown
    try {
      msg = JSON.parse(line)
    } catch {
      // A CLI that prints a banner or a warning to stdout is not a protocol
      // error worth ending the turn over. Surface it as prose and carry on.
      sawOutput()
      push({ type: 'text', text: line })
      return
    }
    for (const event of fromClaudeEvent(msg, names)) {
      if (event.type === 'text' || event.type === 'tool') sawOutput()
      push(event)
    }
  }

  return {
    feed(chunk) {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        handle(buf.slice(0, i))
        buf = buf.slice(i + 1)
      }
    },
    flush() {
      if (buf.trim()) handle(buf)
      buf = ''
    },
  }
}

interface ClaudeBlock {
  type?: string
  text?: string
  name?: string
  id?: string
  tool_use_id?: string
  input?: Record<string, unknown>
  content?: unknown
  is_error?: boolean
}

/**
 * Claude Code's stream-json, reduced to the closed union.
 *
 * Only the parts that mean something to a person watching: what it said, and
 * which Starframe tools it called. Everything else — usage, session ids, init
 * frames — is bookkeeping the panel has no use for.
 */
function fromClaudeEvent(msg: unknown, names: Map<string, string>): ChatEvent[] {
  if (typeof msg !== 'object' || msg === null) return []
  const m = msg as Record<string, unknown>

  if (m.type === 'assistant') {
    const message = m.message as { content?: ClaudeBlock[] } | undefined
    const out: ChatEvent[] = []
    for (const block of message?.content ?? []) {
      // Each block is a complete paragraph, not a delta. Without the break two
      // consecutive blocks render as "…this project declares.Schema read."
      if (block.type === 'text' && block.text) {
        out.push({ type: 'text', text: `${block.text.trimEnd()}\n\n` })
      }
      if (block.type === 'tool_use' && block.name) {
        const name = block.name.replace(/^mcp__starframe__/, '')
        if (block.id) names.set(block.id, name)
        out.push({
          type: 'tool',
          name,
          summary: summarize(block.input),
          ok: true,
          denied: false,
        })
      }
    }
    return out
  }

  if (m.type === 'user') {
    // Tool results come back as a user turn. A denial arrives here, and it is
    // the single most informative thing the panel can show: it is the role
    // working, and it tells the human their scope may be wrong.
    const message = m.message as { content?: ClaudeBlock[] } | undefined
    const out: ChatEvent[] = []
    for (const block of message?.content ?? []) {
      if (block.type !== 'tool_result') continue
      const text = flattenContent(block.content)
      const denied = /"code"\s*:\s*"scope_denied"/.test(text)
      if (denied || block.is_error) {
        out.push({
          type: 'tool',
          name: block.tool_use_id ? (names.get(block.tool_use_id) ?? 'result') : 'result',
          summary: extractMessage(text),
          ok: !block.is_error,
          denied,
        })
      }
    }
    return out
  }

  if (m.type === 'result') {
    const out: ChatEvent[] = []
    if (m.is_error) {
      out.push({
        type: 'error',
        code: 'agent_exit_nonzero',
        message: typeof m.result === 'string' ? m.result : 'the agent reported an error',
      })
    }
    // The CLI bills its own account, so this number is the only truthful cost
    // we will ever see for a CLI run. It goes to the ledger, not just the panel.
    if (typeof m.total_cost_usd === 'number') {
      out.push({ type: 'cost', usd: m.total_cost_usd })
    }
    return out
  }

  return []
}

const flattenContent = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c) => (typeof c === 'object' && c !== null ? String((c as ClaudeBlock).text ?? '') : ''))
      .join('')
  }
  return ''
}

const extractMessage = (text: string): string => {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && 'error' in parsed) {
      return String((parsed as { error: unknown }).error)
    }
  } catch {
    // Not JSON. The raw text is the best summary available.
  }
  return text.slice(0, 200)
}

/** One line. A 4 KB node body in the tool row would bury the transcript. */
function summarize(input: unknown): string {
  if (typeof input !== 'object' || input === null) return ''
  const parts: string[] = []
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (v === undefined || v === null || v === '') continue
    const value = typeof v === 'string' ? v : JSON.stringify(v)
    parts.push(`${k}=${value.length > 48 ? `${value.slice(0, 48)}…` : value}`)
    if (parts.length === 3) break
  }
  return parts.join(' ')
}
