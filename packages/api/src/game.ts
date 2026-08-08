import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import {
  buildForWeb,
  createGame,
  detectEngine,
  engines,
  engineStatus,
  FileDenied,
  gameTemplate,
  godotStatus,
  openInBrowser,
  RepoFiles,
  runGodot,
  viewportFor,
  WEB_BUILD_DIR,
  type EngineStatus,
  type NativeRun,
} from '@starframe/forge'
import {
  createProject,
  getProject,
  linkRepo,
  logActivity,
  StarframeError,
  type Actor,
  type Ctx,
} from '@starframe/core'
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'

/**
 * Making, editing, building and playing the game.
 *
 * Everything the studio needs to be a place you author a game rather than a
 * place you grade one. Kept in its own router because it is the one part of the
 * API that touches the filesystem and spawns a process — two capabilities worth
 * being able to find in one file.
 */

const asError = (err: unknown): StarframeError => {
  if (err instanceof StarframeError) return err
  if (err instanceof FileDenied) return new StarframeError(err.message, 'file_denied', 403)
  const message = err instanceof Error ? err.message : String(err)
  const code = err instanceof Error && 'code' in err ? String(err.code) : 'game_error'
  return new StarframeError(message, code, 400)
}

/**
 * One build at a time, per project.
 *
 * Two concurrent Godot exports write the same `.starframe/web` directory, and
 * the loser wins — you get a half-written wasm with an exit code that says
 * everything is fine. Refusing the second build is the only honest option, and
 * it is also what the user wants: they pressed Play twice because the first one
 * had not visibly started.
 */
const building = new Map<string, AbortController>()

/** Last known outcome per project, so the Play surface survives a page reload. */
const lastBuild = new Map<string, { ok: boolean; at: string; ms: number }>()

/**
 * The game running on this machine, per project.
 *
 * One at a time and tracked here rather than left to the OS, for the reason the
 * user gave when they asked for it: a native run is a window you have to be able
 * to close from the place you opened it. A studio that can start a process it
 * cannot stop is a studio that leaves Godot windows behind after every session.
 */
const runningNative = new Map<string, NativeRun>()

const CreateGame = z.object({
  name: z.string().min(1),
  engine: z.string().default('godot'),
  gameTemplate: z.string().default('topdown'),
  /** Graph template. Defaults to whatever the game template pairs with. */
  template: z.string().optional(),
  location: z.string().nullable().optional(),
})

export function gameRoutes(ctx: Ctx, actorFrom: (req: Request) => Actor): Router {
  const r = Router()

  /**
   * Which engine is this project, and can it build?
   *
   * Read off the repo rather than the database column: the column records what
   * was asked for at creation time and is null for every project made before it
   * existed, whereas `project.godot` or a `starframe.engine` in package.json is
   * the repo saying what it actually is. The stored value is the fallback for a
   * project with no repo yet.
   */
  const engineFor = async (project: {
    repoPath: string | null
    engine: string | null
  }): Promise<EngineStatus> => engineStatus(detectEngine(project.repoPath, project.engine) ?? 'godot')

  // ---- what can we build with? -------------------------------------------

  r.get('/engines', async (_req, res) => {
    // The Godot status travels with the engine list rather than on its own
    // endpoint so the picker cannot render "Godot ✓" next to a machine that has
    // no Godot on it.
    res.json({ engines: engines(), godot: await godotStatus() })
  })

  // ---- create -------------------------------------------------------------

  /**
   * New game: a row, then a directory, then a gate.
   *
   * The row is created FIRST on purpose. If scaffolding then fails — no disk
   * space, a read-only location, no Godot — the user is left in the
   * "linked to nothing" state, which is a state the Adoption surface already
   * explains and offers a way out of. Doing it the other way round would leave
   * a directory on disk that nothing in the product knows about.
   */
  r.post('/games', async (req, res) => {
    const input = CreateGame.parse(req.body ?? {})
    const actor = actorFrom(req)

    // The graph template follows from the game template unless asked otherwise.
    // Picking "top-down explorer" and getting a blank wiki is the wrong default
    // twice over: the person has already said what kind of game this is, and a
    // project with no types is a project where the agent has nothing to write
    // against — which is the entire difference between this and a prompt box.
    const chosen = gameTemplate(input.gameTemplate)
    const project = await createProject(ctx, actor, {
      name: input.name,
      template: input.template ?? chosen?.graphTemplate,
      engine: input.engine,
    })

    try {
      const made = createGame({
        name: input.name,
        engine: input.engine,
        template: input.gameTemplate,
        location: input.location ?? null,
      })
      const linked = await linkRepo(ctx, project.id, actor, made.root)
      await logActivity(ctx, project.id, {
        actor: actor.id,
        roleKey: actor.roleKey,
        action: 'game.create',
        target: made.root,
        detail: {
          engine: made.engine,
          template: made.template.key,
          adopted: made.init.adopted,
          git: made.git,
        },
      })
      res.json({
        project: linked,
        root: made.root,
        engine: made.engine,
        template: {
          key: made.template.key,
          label: made.template.label,
          firstFrame: made.template.firstFrame,
        },
        init: made.init,
        git: made.git,
      })
    } catch (err) {
      // The project survives, and the response says so — "half of it worked"
      // is far more useful than a 500 that leaves the user guessing whether to
      // try the same name again.
      const e = asError(err)
      res.status(e.status).json({
        error: e.message,
        code: e.code,
        project,
        scaffolded: false,
      })
    }
  })

  // ---- files --------------------------------------------------------------

  const filesFor = async (pid: string): Promise<RepoFiles> => {
    const project = await getProject(ctx, pid)
    if (!project.repoPath) {
      throw new StarframeError(
        'this project has no game repo yet',
        'no_repo',
        409,
      )
    }
    return new RepoFiles(project.repoPath)
  }

  r.get('/projects/:pid/files', async (req, res) => {
    const files = await filesFor(req.params.pid)
    res.json({ root: files.root, tree: files.tree() })
  })

  r.get('/projects/:pid/file', async (req, res) => {
    const files = await filesFor(req.params.pid)
    const path = String(req.query.path ?? '')
    const content = files.read(path)
    // Writability travels with the file so the editor can open it read-only
    // rather than discovering the refusal at save time.
    const verdict = files.writable(path)
    res.json({ path, content, writable: verdict.ok, reason: verdict.reason })
  })

  /**
   * A human editing a file in the studio's own editor.
   *
   * Deliberately NOT role-checked the way the agent's `code_write` is: holding a
   * role in the studio is a way to see your scopes working, not a way to lock
   * yourself out of your own repo with no override.
   *
   * The `RepoFiles` rules still apply, and that is on purpose rather than an
   * oversight: containment, and the short deny list that keeps the baseline and
   * the adoption file out of reach. Those two are not about who you are — a
   * baseline edited from the studio is exactly as self-recorded as one edited by
   * an agent, and the gate would mean nothing either way. Your own editor is one
   * `$EDITOR` away, and that route is honest about what it is.
   */
  r.put('/projects/:pid/file', async (req, res) => {
    const files = await filesFor(req.params.pid)
    const body = z.object({ path: z.string(), content: z.string() }).parse(req.body ?? {})
    const actor = actorFrom(req)
    const out = files.write(body.path, body.content)
    await logActivity(ctx, req.params.pid, {
      actor: actor.id,
      roleKey: actor.roleKey,
      action: 'code.write',
      target: out.path,
      detail: { bytes: out.bytes, created: out.created, via: 'studio' },
    })
    res.json(out)
  })

  // ---- build --------------------------------------------------------------

  r.get('/projects/:pid/build', async (req, res) => {
    const project = await getProject(ctx, req.params.pid)
    const engine = await engineFor(project)
    const last = lastBuild.get(req.params.pid) ?? null
    const out = project.repoPath ? join(project.repoPath, WEB_BUILD_DIR, 'index.html') : null
    res.json({
      engine,
      building: building.has(req.params.pid),
      running: runningNative.has(req.params.pid),
      last,
      playable: out !== null && existsSync(out),
      // So the Play surface can frame the game at its real shape rather than
      // stretching it to whatever the window happens to be.
      viewport: project.repoPath ? viewportFor(engine.key, project.repoPath) : null,
    })
  })

  /**
   * Build, streamed.
   *
   * SSE rather than a POST that returns when it is done: a cold export is ~15
   * seconds and a warm one ~3, and the difference between those two with no
   * output on screen is the difference between "working" and "broken". The log
   * IS the feedback.
   */
  r.post('/projects/:pid/build', async (req, res) => {
    const pid = req.params.pid
    const project = await getProject(ctx, pid)
    const actor = actorFrom(req)

    if (!project.repoPath) throw new StarframeError('this project has no game repo yet', 'no_repo', 409)
    if (building.has(pid)) {
      throw new StarframeError('this game is already building', 'build_busy', 409)
    }

    const engine = await engineFor(project)
    if (!engine.ready) {
      throw new StarframeError(
        engine.reason ?? `${engine.label} is not available`,
        'engine_unavailable',
        409,
      )
    }

    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()

    const send = (event: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    }

    const control = new AbortController()
    building.set(pid, control)
    let finished = false
    req.on('close', () => {
      if (!finished) control.abort()
    })

    send({ type: 'start', engine: engine.key, label: engine.label, version: engine.version })

    try {
      const result = await buildForWeb(
        engine.key,
        engine,
        project.repoPath,
        (line) => send({ type: 'log', text: line }),
        control.signal,
      )
      lastBuild.set(pid, { ok: result.ok, at: new Date().toISOString(), ms: result.durationMs })
      send({ type: 'done', ok: result.ok, ms: result.durationMs })
      await logActivity(ctx, pid, {
        actor: actor.id,
        roleKey: actor.roleKey,
        action: 'game.build',
        target: 'web',
        detail: { engine: engine.key, ok: result.ok, ms: result.durationMs },
      }).catch(() => undefined)
    } catch (err) {
      const e = asError(err)
      send({ type: 'error', code: e.code, message: e.message })
      send({ type: 'done', ok: false, ms: 0 })
    } finally {
      finished = true
      building.delete(pid)
      res.end()
    }
  })

  r.post('/projects/:pid/build/stop', (req, res) => {
    const control = building.get(req.params.pid)
    control?.abort()
    res.json({ stopped: control !== undefined })
  })

  // ---- run it for real ----------------------------------------------------

  /**
   * Run the game on this machine, streamed.
   *
   * The web export in the panel is the fast loop, not the real thing. A great
   * many games simply do not run in a browser — anything wanting threads, real
   * file access, a gamepad, a shader path the web renderer does not have — and
   * for the rest, fullscreen, pointer lock and devtools all behave differently
   * inside an iframe than they do in a window. So this route opens the game the
   * way the platform actually runs it, and the two engines mean two different
   * things by that:
   *
   * - Godot: spawn the editor binary on the project directory. It is a child
   *   process, its output is the game's own `print()` calls, and Stop kills it.
   * - three.js / Phaser: the platform IS a browser, so "for real" means the
   *   user's own browser rather than the studio's panel. Nothing is left running
   *   for Starframe to stop, which the response says plainly instead of showing
   *   a Stop button that would be a lie.
   *
   * SSE for the same reason the build is: a Godot window can take several
   * seconds to appear, and a game that prints its way to a crash should print it
   * where you can read it.
   */
  r.post('/projects/:pid/run', async (req, res) => {
    const pid = req.params.pid
    const project = await getProject(ctx, pid)
    const actor = actorFrom(req)

    if (!project.repoPath) throw new StarframeError('this project has no game repo yet', 'no_repo', 409)
    if (runningNative.has(pid)) {
      throw new StarframeError('this game is already running', 'run_busy', 409)
    }

    const engine = await engineFor(project)
    if (!engine.ready) {
      throw new StarframeError(
        engine.reason ?? `${engine.label} is not available`,
        'engine_unavailable',
        409,
      )
    }

    // A browser handoff needs something built to hand off to. Godot does not —
    // it runs from source, which is the whole reason its native run is faster
    // and truer than its export.
    if (engine.native === 'handoff' && !existsSync(join(project.repoPath, WEB_BUILD_DIR, 'index.html'))) {
      throw new StarframeError('build it first — there is nothing to open yet', 'not_built', 409)
    }

    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()

    const send = (event: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    }

    send({ type: 'start', engine: engine.key, label: engine.label, native: engine.native })

    const log = (line: string): void => send({ type: 'log', text: line })
    const run =
      engine.native === 'process' && engine.binary
        ? runGodot(engine.binary, project.repoPath, log)
        : openInBrowser(playUrl(req, pid), log)

    runningNative.set(pid, run)

    // Closing the tab must not kill the game. The opposite of the build stream,
    // and deliberately so: a build is work being done FOR you and is worth
    // abandoning when you look away, whereas a running game is a window you are
    // about to click into. It stops when you press Stop.
    await logActivity(ctx, pid, {
      actor: actor.id,
      roleKey: actor.roleKey,
      action: 'game.run',
      target: engine.native,
      detail: { engine: engine.key },
    }).catch(() => undefined)

    const outcome = await run.done
    runningNative.delete(pid)
    send({ type: 'done', ok: outcome.ok, code: outcome.code })
    res.end()
  })

  r.post('/projects/:pid/run/stop', (req, res) => {
    const run = runningNative.get(req.params.pid)
    run?.stop()
    res.json({ stopped: run !== undefined })
  })

  // ---- play ---------------------------------------------------------------

  /**
   * Serve the exported build.
   *
   * Written by hand rather than with `express.static` for one reason: the root
   * is per-project and comes from the database, so a static mount would have to
   * be created per project at runtime. Containment is `RepoFiles`' job either
   * way — the path below goes through the same resolver every agent write does.
   */
  r.get('/projects/:pid/play/*splat', async (req, res) => {
    const project = await getProject(ctx, req.params.pid)
    if (!project.repoPath) throw new StarframeError('this project has no game repo yet', 'no_repo', 409)

    // Express 5 hands a named wildcard back as an array of segments.
    const splat = (req.params as Record<string, unknown>).splat
    const rel = (Array.isArray(splat) ? splat.join('/') : String(splat ?? '')) || 'index.html'
    const files = new RepoFiles(project.repoPath)
    // Not `files.read` — the wasm is 30MB of binary and must be streamed, not
    // turned into a JS string.
    const abs = files.resolveForServe(join(WEB_BUILD_DIR, rel), WEB_BUILD_DIR)

    if (!existsSync(abs) || statSync(abs).isDirectory()) {
      res.status(404).type('text/plain').send('not built yet')
      return
    }

    res.setHeader('Content-Type', MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream')
    // The build changes under the same URL on every rebuild, and a cached wasm
    // is a game that silently does not reflect the edit you just watched land.
    res.setHeader('Cache-Control', 'no-store')
    // Lets the iframe load it. The export is single-threaded, so full
    // cross-origin isolation (COOP+COEP) is not needed — see scaffold.ts.
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    createReadStream(abs).pipe(res)
  })

  return r
}

/**
 * Where this project's build is being served, as an absolute URL.
 *
 * Built from the request rather than from configuration because the API's port
 * is chosen at startup and can move — the browser asking for a run is already
 * talking to the right place, so the Host header it used is the answer. Only
 * ever handed to `openInBrowser`, which refuses anything that is not loopback
 * http, so a spoofed Host cannot turn this into an open-anything button.
 */
function playUrl(req: Request, pid: string): string {
  const host = req.get('host') ?? '127.0.0.1'
  // `/api` because that is where these routes are mounted (app.ts). Absent it
  // the browser opens on a 404 page, `open` still exits 0, and the log says the
  // handoff succeeded — which is exactly the failure this route exists to avoid.
  return `http://${host}/api/projects/${encodeURIComponent(pid)}/play/index.html`
}

/**
 * `.wasm` is the one that actually matters: served as octet-stream the browser
 * falls back to a slower non-streaming compile, and some versions refuse it
 * outright.
 */
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  // esbuild writes a linked sourcemap; served as octet-stream devtools ignores
  // it and you debug minified output instead of your own TypeScript.
  '.map': 'application/json',
  '.wasm': 'application/wasm',
  '.pck': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.worklet.js': 'text/javascript; charset=utf-8',
}
