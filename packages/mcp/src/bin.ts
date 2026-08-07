import { createContext } from '@starframe/core'
import { storeConfigFromEnv } from '@starframe/db'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { actorFromEnv, createMcpServer } from './server.js'

/**
 * `starframe-mcp` — the MCP server, over stdio.
 *
 * stdio is the transport `claude`, `codex` and Claude Desktop all consume, and
 * it needs no port, no auth and no listening socket. That last part matters:
 * a second HTTP surface would be a second thing to secure for zero users today.
 *
 * NOTHING may be written to stdout except JSON-RPC frames — stdout IS the
 * protocol channel, and a stray console.log corrupts the stream in a way that
 * looks like a client bug. All diagnostics go to stderr.
 */
async function main(): Promise<void> {
  const ctx = await createContext(storeConfigFromEnv())
  const server = createMcpServer({
    ctx,
    actor: actorFromEnv(),
    projectId: process.env.STARFRAME_PROJECT?.trim() || null,
  })

  const shutdown = async (): Promise<void> => {
    try {
      await server.close()
    } finally {
      await ctx.ds.destroy().catch(() => {})
      process.exit(0)
    }
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())

  await server.connect(new StdioServerTransport())
  process.stderr.write(
    `starframe-mcp ready (role=${process.env.STARFRAME_ROLE ?? process.env.STARFRAME_HAT ?? 'none'}, project=${
      process.env.STARFRAME_PROJECT ?? 'unbound'
    })\n`,
  )
}

main().catch((err: unknown) => {
  process.stderr.write(`starframe-mcp failed to start: ${String(err)}\n`)
  process.exit(1)
})
