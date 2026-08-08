import { storeConfigFromEnv, type StoreConfig } from '@starframe/db'
import { createContext } from '@starframe/core'
import express from 'express'
import { existsSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { resolve } from 'node:path'
import { createApp } from './app.js'
import { securityConfigFromEnv } from './security.js'

export interface ServerHandle {
  server: Server
  port: number
  url: string
  store: string
  /** Per-boot session token. Electron hands this to its window; dev logs it. */
  token: string
  close: () => Promise<void>
}

/**
 * One server, three hosts.
 *
 * `pnpm dev` runs it on 4317 with Vite proxying to it. Electron imports this
 * exact function in its main process and points a BrowserWindow at the returned
 * url. A cloud deploy runs the same build with DATABASE_URL set to Postgres.
 * Nothing below this line knows which of the three it is in, and that is the
 * property that makes "runs locally or in the cloud" true rather than aspirational.
 */
export async function startServer(
  opts: { port?: number; store?: StoreConfig; staticDir?: string } = {},
): Promise<ServerHandle> {
  const store = opts.store ?? storeConfigFromEnv()
  const ctx = await createContext(store)
  const security = securityConfigFromEnv()
  const app = createApp(ctx, security)

  // In dev this is absent and Vite serves the SPA. In Electron and in the cloud
  // the built SPA is served from here, so there is only ever one origin.
  const staticDir = opts.staticDir ?? process.env.STARFRAME_STATIC
  if (staticDir && existsSync(staticDir)) {
    const dir = resolve(staticDir)
    app.use(express.static(dir))
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(resolve(dir, 'index.html'))
    })
  }

  const port = opts.port ?? Number(process.env.PORT ?? 4317)
  const server = createServer(app)

  // Loopback, deliberately. This server can spawn a coding agent on the host,
  // so binding 0.0.0.0 would put "run a program on my laptop" on the coffee-shop
  // wifi. A real deploy sets STARFRAME_HOST explicitly and puts a proxy in front.
  const host = process.env.STARFRAME_HOST ?? '127.0.0.1'

  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(port, host, () => ok())
  })

  const actual = (server.address() as { port: number }).port
  return {
    server,
    port: actual,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actual}`,
    store: ctx.store,
    token: security.token,
    close: async () => {
      await new Promise<void>((ok) => server.close(() => ok()))
      await ctx.ds.destroy()
    },
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === `file://${resolve(process.argv[1])}`

if (isDirectRun) {
  startServer()
    .then((handle) => {
      console.log(`starframe api  ${handle.url}`)
      console.log(`store          ${handle.store}`)
    })
    .catch((err) => {
      console.error('failed to start:', err)
      // `synchronize: true` widens a schema happily but cannot reconcile one
      // whose data already violates a constraint the new schema adds. That is
      // always an old database meeting a newer build, and the fix is always the
      // same — so it is worth saying, rather than leaving a TypeORM stack trace
      // as the entire diagnosis.
      if (err instanceof Error && /SQLITE_CONSTRAINT|no such (table|column)/.test(String(err))) {
        const path = process.env.STARFRAME_DB ?? '~/.starframe/starframe.db'
        console.error(
          `\nThis looks like a database written by an older Starframe.\n` +
            `Move it aside and this boots clean — nothing is deleted:\n\n` +
            `  mv ${path} ${path}.old\n`,
        )
      }
      process.exit(1)
    })
}
