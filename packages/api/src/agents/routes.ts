import {
  assertWithinBudget,
  getProject,
  logActivity,
  recordSpend,
  remainingBudget,
  type Actor,
  type Ctx,
} from '@starframe/core'
import { Router, type Request } from 'express'
import { AnthropicRunner } from './anthropic.js'
import { CliRunner, resolveMcpEntry } from './cli.js'
import {
  ConfigPatch,
  anthropicKey,
  applyPatch,
  loadConfig,
  redact,
  saveConfig,
} from './config.js'
import { agentStatuses, pickAgent, statusOf } from './detect.js'
import { agentError, type AgentRunner, type ChatEvent, type RunContext } from './runner.js'

/**
 * One agent run at a time, per project.
 *
 * Not a nicety: every run can spawn a real process holding a database
 * connection, so N browser tabs is N `claude` processes competing for one
 * SQLite file. A refusal the user can see beats a machine that quietly grinds.
 */
const running = new Map<string, AbortController>()

export function agentRoutes(ctx: Ctx, actorFrom: (req: Request) => Actor): Router {
  const r = Router()

  // ---- settings -----------------------------------------------------------

  r.get('/settings', (_req, res) => {
    res.json({ ...redact(), mcp: mcpDescriptor() })
  })

  r.put('/settings', (req, res) => {
    const patch = ConfigPatch.parse(req.body ?? {})
    saveConfig(applyPatch(patch))
    res.json({ ...redact(), mcp: mcpDescriptor() })
  })

  r.get('/agents', (_req, res) => {
    const config = loadConfig()
    res.json({ defaultAgent: config.defaultAgent, agents: agentStatuses(config) })
  })

  // ---- chat ---------------------------------------------------------------

  r.post('/projects/:pid/chat', async (req, res) => {
    const projectId = req.params.pid
    const project = await getProject(ctx, projectId)

    const prompt = String(req.body?.prompt ?? '').trim()
    if (!prompt) throw agentError('bad_request', 'say something first')

    const actor = actorFrom(req)
    const agent = pickAgent(req.body?.agent ? String(req.body.agent) : null)
    if (!agent) {
      throw agentError(
        'agent_unavailable',
        'no agent is available — install the Claude Code CLI, or add an Anthropic API key in Settings',
        409,
      )
    }
    const status = statusOf(agent)
    if (!status.available) throw agentError('agent_unavailable', status.reason, 409)
    if (!agent.enabled) throw agentError('agent_unavailable', `${agent.label} is turned off`, 409)

    if (running.has(projectId)) {
      throw agentError(
        'agent_busy',
        'an agent is already working on this project — stop it, or wait for it to finish',
        409,
      )
    }

    // Refuse before spawning anything if the role is already out of budget: the
    // agent discovers its cap by hitting it, and hitting it should be free.
    await assertWithinBudget(ctx, projectId, actor, 0.01)
    const budgetUsd = await remainingBudget(ctx, projectId, actor)

    const runner = buildRunner(agent, ctx, actor)

    const control = new AbortController()
    running.set(projectId, control)

    // Headers before anything else: a client waiting on the first byte of an
    // SSE stream has no way to tell "thinking" from "hung".
    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    // Proxies that buffer turn a live transcript into one lump at the end.
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()

    const send = (event: ChatEvent): void => {
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    }

    let done = false
    // `close` fires on normal completion too, so without this flag every
    // successful run would log itself as aborted.
    req.on('close', () => {
      if (done) return
      control.abort()
    })

    const runCtx: RunContext = {
      projectId,
      role: actor.roleKey,
      cardId: actor.cardId,
      prompt,
      budgetUsd,
      repoPath: project.repoPath,
      signal: control.signal,
    }

    await logActivity(ctx, projectId, {
      actor: actor.id,
      roleKey: actor.roleKey,
      action: 'agent.start',
      target: agent.key,
      cardId: actor.cardId,
      detail: { runner: agent.kind },
    })

    let tools = 0
    let denials = 0
    let cost = 0

    try {
      for await (const event of runner.run(runCtx)) {
        // Internal accounting; the panel has no use for it and it never leaves.
        if (event.type === 'cost') {
          cost = event.usd
          continue
        }
        if (event.type === 'tool') {
          tools += 1
          if (event.denied) denials += 1
        }
        if (event.type === 'done' && event.costUsd) cost = event.costUsd
        send(event)
      }
    } catch (err) {
      // The stream is already open, so an error cannot become a status code.
      // It becomes the last two events, and the panel renders it as a failure.
      const message = err instanceof Error ? err.message : String(err)
      const code = err instanceof Error && 'code' in err ? String(err.code) : 'agent_error'
      send({ type: 'error', code, message })
      send({ type: 'done', ok: false, reason: 'error' })
    } finally {
      done = true
      running.delete(projectId)
      res.end()
      // The API runner ledgers its own spend as it goes; a CLI run can only be
      // ledgered here, from what the child reported on the way out.
      if (cost > 0 && agent.kind === 'cli') {
        await recordSpend(ctx, projectId, actor, cost).catch(() => undefined)
      }
      await logActivity(ctx, projectId, {
        actor: actor.id,
        roleKey: actor.roleKey,
        action: 'agent.finish',
        target: agent.key,
        cardId: actor.cardId,
        detail: { tools, denials, costUsd: cost },
      }).catch(() => undefined)
    }
  })

  r.post('/projects/:pid/chat/stop', (req, res) => {
    const control = running.get(req.params.pid)
    if (!control) {
      res.json({ stopped: false })
      return
    }
    control.abort()
    res.json({ stopped: true })
  })

  return r
}

function buildRunner(
  agent: ReturnType<typeof pickAgent> & object,
  ctx: Ctx,
  actor: Actor,
): AgentRunner {
  if (agent.kind === 'api') return new AnthropicRunner(agent, anthropicKey(), ctx, actor)

  const mcp = resolveMcpEntry()
  if (!mcp && agent.mcp !== 'none') {
    throw agentError(
      'mcp_unavailable',
      'the Starframe MCP server could not be located — run `pnpm build` once so the agent has tools',
      500,
    )
  }
  return new CliRunner(agent, mcp ?? { command: process.execPath, args: [] })
}

/**
 * How to point any MCP client at this instance.
 *
 * Surfaced in Settings so the studio's chat bar is not the only way in — the
 * same tools belong in Claude Desktop and in a terminal, and telling people the
 * exact command is the difference between a feature and a rumour.
 */
function mcpDescriptor(): {
  available: boolean
  command: string
  args: string[]
  env: Record<string, string>
} {
  const entry = resolveMcpEntry()
  return {
    available: entry !== null,
    command: entry?.command ?? '',
    args: entry?.args ?? [],
    env: {
      ...(process.env.STARFRAME_DB ? { STARFRAME_DB: process.env.STARFRAME_DB } : {}),
      ...(process.env.DATABASE_URL ? { DATABASE_URL: '<your database url>' } : {}),
      STARFRAME_ROLE: '<a role key, or omit for full scope>',
    },
  }
}
