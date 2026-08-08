import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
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
 *   • the cwd is the game repo, or a fresh empty temp directory when there is
 *     no game — never $HOME.
 *   • the child's own filesystem and shell tools are denied by name in the
 *     configured args, so its ONLY route to disk is `mcp__starframe__code_*`,
 *     which goes through `RepoFiles` containment and the role's scope. The cwd
 *     is where a build would run, not a licence to write there.
 *   • it is told all of that in a system prompt (`systemPromptArgs`), because a
 *     coding CLI that cannot find `Read` concludes the product is broken.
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

    // The game repo when there is one, so a CLI agent can actually edit the
    // game; otherwise its own empty directory, because $HOME is never the
    // answer. See `RunContext.repoPath` for why the repo is the right call
    // despite being wider — short version: the gate is the pre-push hook, not
    // the cwd.
    const scratch = ctx.repoPath ? null : mkdtempSync(join(tmpdir(), 'starframe-agent-'))
    const workdir = ctx.repoPath ?? (scratch as string)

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
    const finalArgs = [
      ...args,
      ...this.mcpArgs(ctx),
      ...this.budgetArgs(ctx),
      ...this.systemPromptArgs(ctx),
    ]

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
      // `scratch`, never `workdir` — a recursive delete of `workdir` would erase
      // the user's game the first time a spawn failed.
      if (scratch) rmSync(scratch, { recursive: true, force: true })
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
      if (scratch) rmSync(scratch, { recursive: true, force: true })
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

  /**
   * The one thing the child cannot work out for itself.
   *
   * A coding CLI boots believing it has `Read`, `Edit`, `Write`, `Bash` and
   * `Glob`. Here it has none of them — they are denied by name in the config,
   * deliberately, because every write to the game has to pass `RepoFiles`
   * containment and the role's scope, and a raw `Write` passes neither. Its file
   * access is `mcp__starframe__code_*` instead.
   *
   * Left un-briefed it does the reasonable thing: searches for the tools it
   * expects, finds nothing, and answers "I can't do this — there's no filesystem
   * access in this session." That is a correct description of a broken product,
   * and it is exactly what the first real run produced. This paragraph is the
   * fix, and it is a system prompt rather than a prefix on the user's message so
   * that it cannot be argued with or edited away by what the user typed.
   */
  private systemPromptArgs(ctx: RunContext): string[] {
    if (this.agent.systemPromptFlag === 'none') return []

    const lines = [
      'You are working inside Starframe, a studio for making games with AI.',
      '',
      'YOUR TOOLS. Your own file and shell tools (Read, Edit, Write, Bash, Glob,',
      'Grep) are switched off in this session. This is deliberate and permanent —',
      'do not look for them, do not report their absence as a blocker, and do not',
      'ask the user to paste file contents. Everything you need is on the',
      '`starframe` MCP server:',
      '',
      '  mcp__starframe__code_tree    — list the game files',
      '  mcp__starframe__code_read    — read one file, whole',
      '  mcp__starframe__code_search  — plain substring search across the repo',
      '  mcp__starframe__code_write   — create or replace one file, whole',
      '  mcp__starframe__code_delete  — remove one file',
      '',
      'There are also tools for the wiki, the board and art. Call',
      '`mcp__starframe__code_tree` first on any task that touches the game, so you',
      'edit the files that exist instead of inventing a parallel set.',
      '',
      'HOW TO EDIT. There is no partial-edit tool. Read the file, decide, then',
      'write the complete new contents. A patch that applies to the wrong line is',
      'worse than a rewrite you can see.',
      '',
      'WHAT YOU MAY TOUCH. Writes are refused outside the repo, and refused for',
      '`starframe.json`, `starframe-baseline.json`, `CLAUDE.md`, and engine or',
      'version-control internals. A refusal is the system working — say what you',
      'were trying to do and why, do not try to route around it.',
      '',
      'AFTER YOU WRITE. Say plainly which files you changed. The user presses',
      'Build & play to see it; you do not build, and you do not commit.',
    ]

    if (ctx.role) {
      lines.push(
        '',
        `YOUR ROLE. You are acting as "${ctx.role}". Your writes are checked`,
        'against that role. If one is refused, that is the scope working — report',
        'it rather than trying another path to the same file.',
      )
    }
    if (!ctx.repoPath) {
      lines.push(
        '',
        'NOTE: this project has no game repo linked yet, so the code tools will',
        'refuse. You can still write the wiki, the board and art prompts.',
      )
    }

    return ['--append-system-prompt', lines.join('\n')]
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
 * or a TypeScript loader to start it — EXCEPT when the source is newer, which
 * is the whole of dev.
 *
 * That exception is not a nicety. The bundle is built by `pnpm build`, and
 * `pnpm dev` does not build it. Add a tool to `packages/mcp/src/tools.ts`, watch
 * the API hot-reload, ask the agent to use the new tool, and it reports that no
 * such tool exists — because it is talking to a bundle from before you wrote it.
 * There is no error anywhere in that chain: the stale server answers `tools/list`
 * perfectly well, with yesterday's list. This cost a full debugging pass to find
 * once, which is one more than it should ever cost.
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
    const source = join(root, 'src', 'bin.ts')
    const hasBundle = existsSync(bundled)
    const hasSource = existsSync(source)
    if (!hasBundle && !hasSource) continue

    if (hasSource && (!hasBundle || newestSource(join(root, 'src')) > mtime(bundled))) {
      const tsx = findTsx(root)
      if (tsx) {
        if (hasBundle) {
          console.warn(
            `[api] ${bundled} is older than its source — running the MCP server from src. ` +
              `Run "pnpm -C packages/mcp build" to refresh the bundle.`,
          )
        }
        // The root tsconfig is the one carrying experimentalDecorators, which
        // TypeORM's entities need; the per-package one does not cover them.
        return { command: tsx, args: ['--tsconfig', resolve(root, '../../tsconfig.json'), source] }
      }
    }
    if (hasBundle) return { command: process.execPath, args: [bundled] }
  }
  return null
}

const mtime = (path: string): number => {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

/** Newest mtime anywhere under a directory. Small tree; a full walk is fine. */
function newestSource(dir: string): number {
  let newest = 0
  const walk = (d: string): void => {
    let entries: string[]
    try {
      entries = readdirSync(d)
    } catch {
      return
    }
    for (const name of entries) {
      const abs = join(d, name)
      let st
      try {
        st = statSync(abs)
      } catch {
        continue
      }
      if (st.isDirectory()) walk(abs)
      else if (st.mtimeMs > newest) newest = st.mtimeMs
    }
  }
  walk(dir)
  return newest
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
