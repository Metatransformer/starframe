import { StarframeError, type Actor, type Ctx } from '@starframe/core'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { Session, TOOLS } from './tools.js'

export const MCP_NAME = 'starframe'
export const MCP_VERSION = '0.1.0'

export interface McpOptions {
  ctx: Ctx
  actor: Actor
  /** Bind the session to one project. Null means the agent must call project_use. */
  projectId?: string | null
}

/**
 * A tool result an agent can act on.
 *
 * Errors are returned as `isError` content rather than thrown, because a thrown
 * JSON-RPC error ends the agent's turn while a returned one lets it read the
 * sentence and try something else. A scope denial in particular is not a crash
 * — it is the system telling the agent what it may do — so it must survive as
 * readable prose with its code attached.
 */
function ok(value: unknown): CallToolResult {
  return {
    content: [
      { type: 'text', text: value === undefined ? 'ok' : JSON.stringify(value, null, 2) },
    ],
  }
}

function fail(err: unknown): CallToolResult {
  if (err instanceof StarframeError) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({ error: err.message, code: err.code, ...err.detail }, null, 2),
        },
      ],
    }
  }
  const message = err instanceof Error ? err.message : String(err)
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message, code: 'internal' }, null, 2) }],
  }
}

export function createMcpServer(opts: McpOptions): McpServer {
  const session = new Session(opts.ctx, opts.actor, opts.projectId ?? null)

  const server = new McpServer(
    { name: MCP_NAME, version: MCP_VERSION },
    {
      instructions:
        'Starframe is the authoring graph for a game project. Everything is a node of a declared ' +
        'kind, joined by declared predicates. Read graph_kinds and graph_predicates before writing ' +
        'anything — the schema is project data, not a fixed vocabulary.\n\n' +
        (opts.actor.hatKey
          ? `You are wearing the "${opts.actor.hatKey}" hat. Its scope is enforced in the write ` +
            'path, not by this instruction: a write outside it is refused and logged. Call ' +
            'hats_list to read your own scope.\n\n'
          : '') +
        'To work the board: board_next → board_claim → do the work → board_move_card → ' +
        'board_release. Always claim before you start.',
    },
  )

  for (const def of TOOLS) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.input,
        annotations: {
          title: def.title,
          readOnlyHint: def.readOnly,
          destructiveHint: def.name === 'graph_delete_node',
          openWorldHint: false,
        },
      },
      async (args: unknown): Promise<CallToolResult> => {
        try {
          return ok(await def.run(session, (args ?? {}) as Record<string, unknown>))
        } catch (err) {
          return fail(err)
        }
      },
    )
  }

  return server
}

/**
 * Resolve who is acting from the environment.
 *
 * The hat is supplied by whoever launched the process — the studio when it
 * spawns a CLI agent, or the user's own MCP config — and there is no tool that
 * changes it. An agent that could widen its own scope has no scope.
 */
export function actorFromEnv(env: NodeJS.ProcessEnv = process.env): Actor {
  const hat = env.STARFRAME_HAT?.trim() || null
  return {
    id: env.STARFRAME_ACTOR?.trim() || (hat ? `agent:${hat}` : 'agent:mcp'),
    hatKey: hat,
    cardId: env.STARFRAME_CARD?.trim() || null,
  }
}
