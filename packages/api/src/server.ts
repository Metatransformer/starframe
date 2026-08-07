import { storeConfigFromEnv, type StoreConfig } from '@gamestack/db'
import { createContext } from '@gamestack/core'
import express from 'express'
import { existsSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { resolve } from 'node:path'
import { createApp } from './app.js'

export interface ServerHandle {
  server: Server
  port: number
  url: string
  store: string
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
  const app = createApp(ctx)

  // In dev this is absent and Vite serves the SPA. In Electron and in the cloud
  // the built SPA is served from here, so there is only ever one origin.
  const staticDir = opts.staticDir ?? process.env.GAMESTACK_STATIC
  if (staticDir && existsSync(staticDir)) {
    const dir = resolve(staticDir)
    app.use(express.static(dir))
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(resolve(dir, 'index.html'))
    })
  }

  const port = opts.port ?? Number(process.env.PORT ?? 4317)
  const server = createServer(app)

  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(port, () => ok())
  })

  const actual = (server.address() as { port: number }).port
  return {
    server,
    port: actual,
    url: `http://127.0.0.1:${actual}`,
    store: ctx.store,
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
      console.log(`gamestack api  ${handle.url}`)
      console.log(`store          ${handle.store}`)
    })
    .catch((err) => {
      console.error('failed to start:', err)
      process.exit(1)
    })
}
