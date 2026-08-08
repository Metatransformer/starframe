import Anthropic from '@anthropic-ai/sdk'
import type {
  MessageParam,
  Tool,
  ToolResultBlockParam,
  ToolUseBlock,
} from '@anthropic-ai/sdk/resources/messages'
import { assertWithinBudget, recordSpend, StarframeError, type Actor, type Ctx } from '@starframe/core'
import { Session, TOOLS, TOOLS_BY_NAME } from '@starframe/mcp'
import { z } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import type { ApiAgentConfig } from './config.js'
import { agentError, type AgentRunner, type ChatEvent, type RunContext } from './runner.js'

/**
 * The bring-your-own-key path.
 *
 * The CLI runner is the better deal — someone else maintains that agent loop —
 * but it needs a coding CLI installed, and "configure a key" is the thing most
 * people can actually do. So this exists, and it is deliberately the small
 * version: one model, a bounded number of turns, the same tools the MCP server
 * exposes, called in-process instead of over stdio.
 *
 * Because it runs in-process, this is also the only runner whose spend we can
 * see. It is therefore the only one the budget cap can apply to — see the
 * ledger calls below, and the honest note about CLI runs in TODOS.md.
 */
export class AnthropicRunner implements AgentRunner {
  readonly kind = 'api' as const

  constructor(
    private readonly agent: ApiAgentConfig,
    private readonly apiKey: string,
    private readonly ctx: Ctx,
    private readonly actor: Actor,
  ) {}

  async *run(ctx: RunContext): AsyncIterable<ChatEvent> {
    if (!this.apiKey) {
      throw agentError('agent_unavailable', 'no Anthropic API key is configured', 409)
    }

    const client = new Anthropic({ apiKey: this.apiKey })
    const session = new Session(this.ctx, this.actor, ctx.projectId)

    const messages: MessageParam[] = [{ role: 'user', content: ctx.prompt }]
    let spentUsd = 0

    yield { type: 'start', agent: this.agent.key, role: ctx.role, runner: 'api' }

    let reason: 'end' | 'empty' | 'error' | 'aborted' | 'timeout' = 'end'
    let saidSomething = false

    try {
      for (let turn = 0; turn < this.agent.maxTurns; turn += 1) {
        // Checked before every turn, not once per run: a tool loop is exactly
        // the shape that turns one cheap request into forty expensive ones.
        await assertWithinBudget(this.ctx, ctx.projectId, this.actor, estimateTurnUsd(this.agent.model))

        const stream = client.messages.stream(
          {
            model: this.agent.model,
            max_tokens: 4096,
            system: systemPrompt(ctx.role),
            tools: ANTHROPIC_TOOLS,
            messages,
          },
          { signal: ctx.signal },
        )

        // Deltas as they arrive, so the panel fills in while the model writes.
        const pending: ChatEvent[] = []
        let wake: (() => void) | null = null
        stream.on('text', (delta) => {
          saidSomething = true
          pending.push({ type: 'text', text: delta })
          wake?.()
          wake = null
        })

        let settled = false
        const final = stream.finalMessage().finally(() => {
          settled = true
          wake?.()
          wake = null
        })

        while (!settled || pending.length > 0) {
          if (pending.length === 0) {
            await Promise.race([
              new Promise<void>((res) => {
                wake = res
              }),
              final.catch(() => undefined),
            ])
            continue
          }
          yield pending.shift() as ChatEvent
        }

        const message = await final
        spentUsd += costOf(this.agent.model, message.usage)

        const toolUses = message.content.filter(
          (b): b is ToolUseBlock => b.type === 'tool_use',
        )
        if (toolUses.length === 0) break

        messages.push({ role: 'assistant', content: message.content })

        const results: ToolResultBlockParam[] = []
        for (const use of toolUses) {
          const def = TOOLS_BY_NAME.get(use.name)
          if (!def) {
            yield { type: 'tool', name: use.name, summary: 'unknown tool', ok: false, denied: false }
            results.push({
              type: 'tool_result',
              tool_use_id: use.id,
              is_error: true,
              content: `no such tool: ${use.name}`,
            })
            continue
          }

          try {
            const out = await def.run(session, (use.input ?? {}) as Record<string, unknown>)
            saidSomething = true
            yield {
              type: 'tool',
              name: use.name,
              summary: summarize(use.input),
              ok: true,
              denied: false,
            }
            results.push({
              type: 'tool_result',
              tool_use_id: use.id,
              content: JSON.stringify(out),
            })
          } catch (err) {
            // A scope denial is a normal, informative outcome — the role working.
            // It goes back to the model as a tool result so it can adapt, and to
            // the panel so the human can see their scope refusing something.
            const denied = err instanceof StarframeError && err.code === 'scope_denied'
            const message_ = err instanceof Error ? err.message : String(err)
            saidSomething = true
            yield { type: 'tool', name: use.name, summary: message_, ok: false, denied }
            results.push({
              type: 'tool_result',
              tool_use_id: use.id,
              is_error: true,
              content: message_,
            })
          }
        }

        messages.push({ role: 'user', content: results })

        if (turn === this.agent.maxTurns - 1) {
          yield {
            type: 'error',
            code: 'agent_max_turns',
            message: `stopped after ${this.agent.maxTurns} turns — raise the turn cap in settings, or ask for less at once`,
          }
          reason = 'error'
        }
      }

      if (reason === 'end' && !saidSomething) reason = 'empty'
    } catch (err) {
      if (ctx.signal.aborted) {
        reason = 'aborted'
      } else if (err instanceof StarframeError) {
        yield { type: 'error', code: err.code, message: err.message }
        reason = 'error'
      } else {
        yield {
          type: 'error',
          code: 'agent_api_error',
          message: err instanceof Error ? err.message : String(err),
        }
        reason = 'error'
      }
    } finally {
      // Recorded even on abort and error: tokens spent before the stop were
      // still spent, and a cap that only counts successful runs is not a cap.
      await recordSpend(this.ctx, ctx.projectId, this.actor, spentUsd).catch(() => undefined)
    }

    yield { type: 'done', ok: reason === 'end', reason, costUsd: round(spentUsd) }
  }
}

const systemPrompt = (role: string | null): string =>
  [
    'You are working inside Starframe, a framework for building games with AI.',
    'The game lives in a typed wiki: pages of declared types, joined by declared relations. Everything addressable — pages, cards, images, prompts, types, roles — has a ref in one address space.',
    role
      ? `You hold the "${role}" role. It is a hard boundary, not advice — writes outside its scope are refused by the database, not by you. If a tool is refused, say so plainly and suggest which role could do it.`
      : "You are acting without a role, so you have the project owner's scope.",
    'Read before you write: call wiki_types and wiki_relations so you use the types this project actually declares.',
    'Prefer few, well-formed writes over many small ones, and use [[ref]] links in bodies so the wiki stays connected.',
    '',
    'THE GAME ITSELF is real files on disk, reached with code_tree, code_read, code_search, code_write and code_delete.',
    'Always code_tree and code_read before code_write. code_write replaces a whole file, so writing without reading destroys work you never saw.',
    'You cannot leave the repo, and you cannot edit starframe.json, starframe-baseline.json or CLAUDE.md — those are what make the gate mean something. Do not ask for a way around it; there is not one.',
    'This is Godot 4 with GDScript. Tabs, not spaces. Typed declarations (`var speed := 200.0`). Keep every script under 500 lines — the gate counts.',
    'When you change how the game plays, say which file you changed and what the user should press to see it.',
  ].join('\n')

/**
 * The same tool registry the MCP server publishes, in Anthropic's shape.
 *
 * Built once at module load. Two definitions of the agent surface would drift,
 * and the drift would show up as an agent that can do more in the chat bar than
 * it can in Claude Desktop.
 */
const ANTHROPIC_TOOLS: Tool[] = TOOLS.map((t) => {
  const schema = zodToJsonSchema(z.object(t.input), { target: 'openApi3' }) as Record<
    string,
    unknown
  >
  return {
    name: t.name,
    description: t.description,
    input_schema: {
      type: 'object',
      properties: (schema.properties ?? {}) as Record<string, unknown>,
      ...(Array.isArray(schema.required) ? { required: schema.required as string[] } : {}),
    },
  } as Tool
})

/**
 * Per-million-token prices, input/output.
 *
 * A wrong number here produces a wrong ledger, so it is a plain table rather
 * than a guess derived from the model name. An unknown model falls back to the
 * most expensive row: over-charging a budget stops work, under-charging it
 * spends money that was capped.
 */
const PRICES: Record<string, { in: number; out: number }> = {
  'claude-opus-5': { in: 5, out: 25 },
  'claude-sonnet-5': { in: 3, out: 15 },
  'claude-haiku-4-5-20251001': { in: 1, out: 5 },
}
const FALLBACK_PRICE = { in: 5, out: 25 }

const priceFor = (model: string): { in: number; out: number } => PRICES[model] ?? FALLBACK_PRICE

function costOf(model: string, usage: { input_tokens: number; output_tokens: number }): number {
  const p = priceFor(model)
  return (usage.input_tokens / 1e6) * p.in + (usage.output_tokens / 1e6) * p.out
}

/** What one more turn might plausibly cost, for the pre-flight cap check. */
const estimateTurnUsd = (model: string): number => {
  const p = priceFor(model)
  return (20_000 / 1e6) * p.in + (2_000 / 1e6) * p.out
}

const round = (usd: number): number => Math.round(usd * 10_000) / 10_000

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
