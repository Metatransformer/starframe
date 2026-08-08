import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'

/**
 * Where your bots and your keys are configured.
 *
 * Server-side, and only server-side. A provider key that reaches the browser is
 * a key in the devtools network tab, in a screenshot, and in whatever extension
 * the user has installed. Nothing in this file is ever serialized to a client
 * except through `redact()`.
 */

export const CONFIG_PATH = (): string =>
  process.env.STARFRAME_CONFIG
    ? process.env.STARFRAME_CONFIG
    : join(homedir(), '.starframe', 'config.json')

/**
 * A CLI agent: a program on this machine that already knows how to run a tool
 * loop. We do not reimplement one — we hand it Starframe over MCP and read its
 * stream.
 */
const CliAgent = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  kind: z.literal('cli'),
  /** Looked up on PATH. Never taken from a request. */
  command: z.string().min(1),
  /** `{prompt}` is substituted; everything else is passed through verbatim. */
  args: z.array(z.string()),
  /**
   * How to read the child's stdout.
   *   claude-stream-json — newline-delimited Claude Code events
   *   text              — plain stdout, streamed as-is
   */
  stream: z.enum(['claude-stream-json', 'text']).default('text'),
  /**
   * How the MCP server is handed to this CLI.
   *   claude-mcp-config — `--mcp-config <json>` + `--strict-mcp-config`
   *   codex-toml        — `-c mcp_servers.starframe={…}`
   *   none              — the agent gets no Starframe tools
   */
  mcp: z.enum(['claude-mcp-config', 'codex-toml', 'none']).default('none'),
  /**
   * How this CLI is told its spend ceiling.
   *   claude-max-budget — `--max-budget-usd <n>`
   *   none              — it cannot be capped, and the run is unmetered
   */
  budgetFlag: z.enum(['claude-max-budget', 'none']).default('none'),
  /**
   * How this CLI takes an extra system prompt.
   *   claude-append — `--append-system-prompt <text>`
   *   none          — it gets no briefing, and will behave like a generic agent
   *
   * Not cosmetic. A coding CLI arrives believing it has Read/Edit/Bash; here it
   * has none of them, and its file access is the Starframe MCP tools instead.
   * Without a briefing it searches for the tools it expects, does not find them,
   * and reports that it cannot help — which is what happened the first time this
   * was run against a real game.
   */
  systemPromptFlag: z.enum(['claude-append', 'none']).default('none'),
  enabled: z.boolean().default(true),
  /**
   * False means we ship the wiring but have not exercised it here. Surfaced in
   * the UI, because "configured" and "known to work" are different claims.
   */
  verified: z.boolean().default(false),
})

/** A provider agent: we drive the model API and run the tool loop ourselves. */
const ApiAgent = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  kind: z.literal('api'),
  provider: z.literal('anthropic'),
  model: z.string().min(1),
  maxTurns: z.number().int().min(1).max(40).default(12),
  enabled: z.boolean().default(true),
  verified: z.boolean().default(true),
})

export const AgentConfig = z.discriminatedUnion('kind', [CliAgent, ApiAgent])
export type AgentConfig = z.infer<typeof AgentConfig>
export type CliAgentConfig = z.infer<typeof CliAgent>
export type ApiAgentConfig = z.infer<typeof ApiAgent>

export const StarframeConfig = z.object({
  version: z.literal(1).default(1),
  defaultAgent: z.string().nullable().default(null),
  agents: z.array(AgentConfig).default([]),
  providers: z
    .object({
      anthropic: z.object({ apiKey: z.string().default('') }).default({ apiKey: '' }),
    })
    .default({ anthropic: { apiKey: '' } }),
})
export type StarframeConfig = z.infer<typeof StarframeConfig>

/**
 * The agents a fresh install offers.
 *
 * `claude` is the one exercised end to end here. `codex` ships wired but
 * unverified — see `verified` above. Neither entry carries a key: a CLI agent
 * authenticates itself, which is most of why shelling out to one is the cheap
 * path.
 */
export const DEFAULT_AGENTS: AgentConfig[] = [
  {
    key: 'claude',
    label: 'Claude Code',
    kind: 'cli',
    command: 'claude',
    args: [
      '--print',
      '{prompt}',
      '--output-format',
      'stream-json',
      // stream-json emits nothing without it. Omitting this is the difference
      // between a live transcript and a panel that sits empty until exit.
      '--verbose',
      // Without this the child inherits every MCP server the user has installed
      // globally, which is both a surprise and a much larger blast radius.
      '--strict-mcp-config',
      // In non-interactive mode an unpermitted tool call is DENIED, so without
      // an allowlist the agent silently does nothing. This grants exactly the
      // Starframe tools and nothing else.
      '--allowedTools',
      'mcp__starframe',
      // Otherwise the child inherits the operator's own skills and slash
      // commands, several of which shell out.
      '--disable-slash-commands',
      // The CLI ships its own filesystem and shell tools, and a role only governs
      // the graph. This list is EXHAUSTIVE BY NAME because there is no wildcard:
      // `--allowedTools` grants, it does not exclude, and `--permission-mode
      // manual` still auto-approves several built-ins. Measured, not assumed —
      // with Monitor missing from this list an agent asked for `whoami` found it
      // and ran the command. A denylist is best-effort; see TODOS.md.
      '--disallowedTools',
      'Bash,BashOutput,KillShell,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,' +
        'NotebookEdit,Task,Agent,Workflow,Monitor,TaskCreate,TaskOutput,TaskUpdate,' +
        'TaskStop,TaskList,TaskGet,Skill,CronCreate,CronDelete,CronList,SendMessage,' +
        'RemoteTrigger,PushNotification,Artifact',
    ],
    stream: 'claude-stream-json',
    mcp: 'claude-mcp-config',
    budgetFlag: 'claude-max-budget',
    systemPromptFlag: 'claude-append',
    enabled: true,
    verified: true,
  },
  {
    key: 'codex',
    label: 'Codex CLI',
    kind: 'cli',
    command: 'codex',
    args: [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '{prompt}',
    ],
    stream: 'text',
    mcp: 'codex-toml',
    budgetFlag: 'none',
    // Codex has no `--append-system-prompt`. It runs `--sandbox read-only`, so
    // its own tools cannot write either way and the MCP tools are still its only
    // route — but it goes in un-briefed, which is part of why this entry is
    // `verified: false`.
    systemPromptFlag: 'none',
    enabled: true,
    verified: false,
  },
  {
    key: 'anthropic',
    label: 'Claude (API key)',
    kind: 'api',
    provider: 'anthropic',
    model: 'claude-opus-5',
    maxTurns: 12,
    enabled: true,
    verified: true,
  },
]

const DEFAULT_CONFIG: StarframeConfig = {
  version: 1,
  defaultAgent: 'claude',
  agents: DEFAULT_AGENTS,
  providers: { anthropic: { apiKey: '' } },
}

/**
 * Fields that are a property of the CLI program, not a user preference.
 *
 * A config written before a field existed parses fine — zod fills the schema
 * default — and that is the failure mode to worry about, because the default is
 * "off" and the symptom is a feature that silently does nothing on every machine
 * that has ever run the studio. `systemPromptFlag` is exactly that: whether the
 * agent gets told which tools it has. Anything speaking Claude Code's MCP
 * wiring speaks its `--append-system-prompt` too, so infer it rather than
 * waiting for the user to hand-edit a file they have never opened.
 *
 * A value they DID choose is left alone — this only fills the gap.
 */
function backfill(agent: AgentConfig): AgentConfig {
  if (agent.kind !== 'cli') return agent
  if (agent.systemPromptFlag !== 'none') return agent
  if (agent.mcp !== 'claude-mcp-config') return agent
  return { ...agent, systemPromptFlag: 'claude-append' }
}

let cached: StarframeConfig | null = null

export function loadConfig(force = false): StarframeConfig {
  if (cached && !force) return cached
  const path = CONFIG_PATH()
  if (!existsSync(path)) {
    cached = DEFAULT_CONFIG
    return cached
  }
  try {
    const parsed = StarframeConfig.safeParse(JSON.parse(readFileSync(path, 'utf8')))
    if (!parsed.success) {
      // A hand-edited config with one bad field must not brick the studio, but
      // it must also not be silently replaced — the user would lose their keys
      // and never know why.
      console.warn(`[api] ${path} is invalid, using defaults:`, parsed.error.issues[0]?.message)
      cached = DEFAULT_CONFIG
      return cached
    }
    // Agents added by a later version appear on upgrade; user edits win.
    const known = new Set(parsed.data.agents.map((a) => a.key))
    const merged = [...parsed.data.agents, ...DEFAULT_AGENTS.filter((a) => !known.has(a.key))]
    cached = { ...parsed.data, agents: merged.map(backfill) }
    return cached
  } catch (err) {
    console.warn(`[api] could not read ${path}:`, err instanceof Error ? err.message : err)
    cached = DEFAULT_CONFIG
    return cached
  }
}

export function saveConfig(next: StarframeConfig): StarframeConfig {
  const path = CONFIG_PATH()
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  // writeFileSync's mode only applies on create, so an existing file keeps
  // whatever permissions it had. This file holds API keys.
  chmodSync(path, 0o600)
  cached = next
  return next
}

export interface KeyState {
  configured: boolean
  /** `env` wins over the file, and saying so avoids "I changed it and nothing happened". */
  source: 'env' | 'file' | 'none'
  hint: string
}

/** The live Anthropic key. Never leaves the server. */
export function anthropicKey(config = loadConfig()): string {
  return process.env.ANTHROPIC_API_KEY?.trim() || config.providers.anthropic.apiKey.trim()
}

export function anthropicKeyState(config = loadConfig()): KeyState {
  const fromEnv = process.env.ANTHROPIC_API_KEY?.trim()
  const fromFile = config.providers.anthropic.apiKey.trim()
  const value = fromEnv || fromFile
  if (!value) return { configured: false, source: 'none', hint: '' }
  return {
    configured: true,
    source: fromEnv ? 'env' : 'file',
    hint: `…${value.slice(-4)}`,
  }
}

/**
 * The client-facing shape. There is deliberately no route that returns a key —
 * only whether one exists, where it came from, and its last four characters.
 */
export function redact(config = loadConfig()) {
  return {
    version: config.version,
    defaultAgent: config.defaultAgent,
    agents: config.agents.map((a) => ({
      key: a.key,
      label: a.label,
      kind: a.kind,
      enabled: a.enabled,
      verified: a.verified,
      ...(a.kind === 'cli'
        ? { command: a.command, mcp: a.mcp }
        : { provider: a.provider, model: a.model }),
    })),
    providers: { anthropic: anthropicKeyState(config) },
  }
}

/** Only the fields a client may set. Keys are write-only; '' means "leave alone". */
export const ConfigPatch = z.object({
  defaultAgent: z.string().nullable().optional(),
  enable: z.record(z.boolean()).optional(),
  model: z.record(z.string()).optional(),
  anthropicApiKey: z.string().optional(),
  clearAnthropicApiKey: z.boolean().optional(),
})
export type ConfigPatch = z.infer<typeof ConfigPatch>

export function applyPatch(patch: ConfigPatch, base = loadConfig()): StarframeConfig {
  const agents = base.agents.map((a) => {
    const enabled = patch.enable?.[a.key]
    const model = patch.model?.[a.key]
    if (a.kind === 'api') {
      return { ...a, enabled: enabled ?? a.enabled, model: model ?? a.model }
    }
    return { ...a, enabled: enabled ?? a.enabled }
  })

  let apiKey = base.providers.anthropic.apiKey
  if (patch.clearAnthropicApiKey) apiKey = ''
  // An empty string is the UI's "I did not touch this", not "erase it" —
  // otherwise every settings save with a masked field wipes the key.
  else if (patch.anthropicApiKey && patch.anthropicApiKey.trim()) {
    apiKey = patch.anthropicApiKey.trim()
  }

  const defaultAgent =
    patch.defaultAgent !== undefined ? patch.defaultAgent : base.defaultAgent

  return {
    version: 1,
    defaultAgent,
    agents,
    providers: { anthropic: { apiKey } },
  }
}

export function findAgent(key: string, config = loadConfig()): AgentConfig | null {
  return config.agents.find((a) => a.key === key) ?? null
}
