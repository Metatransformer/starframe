import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { build as esbuild, formatMessages, version as esbuildVersion } from 'esbuild'

/**
 * Building a TypeScript game — three.js and Phaser.
 *
 * The whole design here answers one question: what does a person have to do
 * between "Create game" and seeing it move? For Godot the answer is "install
 * Godot", which is a real cost but at least a familiar one. For a web game the
 * obvious answer would be `npm install`, and that answer is wrong for this
 * product. It needs a network, it takes minutes, it drops 200MB of node_modules
 * into a repo whose file tree is a first-class surface in the studio, and it
 * fails in ways ("EACCES", "peer dep", a corporate proxy) that have nothing to
 * do with making a game. A New Game button that sometimes ends in an npm error
 * is not a New Game button.
 *
 * So Starframe brings its own. `three` and `phaser` are dependencies of THIS
 * package, and the bundler is pointed at wherever they landed. A brand-new game
 * has no node_modules, no lockfile, and no install step, and it builds in about
 * a hundred milliseconds.
 *
 * The escape hatch is the good part: those directories are passed as
 * `nodePaths`, which esbuild consults only AFTER normal resolution fails. Run
 * `npm install` in your game and your copy wins — you get editor types and a
 * version you pin yourself, and nothing about the build changes. The zero-setup
 * path and the real-project path are the same path, entered at different times.
 */

const require_ = createRequire(import.meta.url)

/** Bundled output name. Referenced by the scaffold's `public/index.html`. */
const BUNDLE = 'bundle.js'

/** Copied verbatim into the build. Assets, the page itself, its stylesheet. */
const PUBLIC_DIR = 'public'

/** Entry point, by convention rather than configuration. */
const ENTRY = join('src', 'main.ts')

export interface WebEngine {
  key: 'three' | 'phaser'
  label: string
  /** The npm package the scaffold imports. */
  pkg: string
}

export const WEB_ENGINES: WebEngine[] = [
  { key: 'three', label: 'three.js', pkg: 'three' },
  { key: 'phaser', label: 'Phaser', pkg: 'phaser' },
]

export const isWebEngine = (key: string): key is 'three' | 'phaser' =>
  WEB_ENGINES.some((e) => e.key === key)

/**
 * The directory a package was installed into, found by resolving it and walking
 * up to the enclosing `node_modules`.
 *
 * Written this way rather than `require.resolve('three/package.json')` because
 * a package with an `exports` map is entitled to refuse that path, and both of
 * these do in some versions. Resolving the package's own entry point always
 * works, and the answer is a few `dirname`s away.
 */
function nodeModulesHolding(pkg: string): string | null {
  let dir: string
  try {
    dir = dirname(require_.resolve(pkg))
  } catch {
    return null
  }
  while (dir !== dirname(dir)) {
    if (basename(dir) === 'node_modules') return dir
    dir = dirname(dir)
  }
  return null
}

/**
 * Installed version of a bundled library.
 *
 * Read twice: once for the badge on the Play surface, and once when a scaffold
 * writes its `package.json`, so the dependency a new game declares is the one
 * Starframe would actually hand it.
 */
export function bundledVersion(pkg: string): string | null {
  const holder = nodeModulesHolding(pkg)
  if (!holder) return null
  try {
    const raw = readFileSync(join(holder, pkg, 'package.json'), 'utf8')
    const v = (JSON.parse(raw) as { version?: unknown }).version
    return typeof v === 'string' ? v : null
  } catch {
    return null
  }
}

export interface WebStatus {
  ready: boolean
  /** e.g. `0.185.1`. Null if the library could not be found at all. */
  version: string | null
  reason: string | null
}

/**
 * Can we build this engine on this machine?
 *
 * Almost always yes, and that is the point — there is no external toolchain to
 * install. It can only fail if Starframe's own dependencies are missing, which
 * means a broken install rather than a missing prerequisite, so the reason says
 * that instead of sending someone off to a download page.
 */
export function webStatus(engine: string): WebStatus {
  const spec = WEB_ENGINES.find((e) => e.key === engine)
  if (!spec) return { ready: false, version: null, reason: `${engine} is not a web engine` }
  const version = bundledVersion(spec.pkg)
  if (!version) {
    return {
      ready: false,
      version: null,
      reason: `Starframe could not find its bundled copy of ${spec.pkg} — reinstall Starframe's dependencies (pnpm install)`,
    }
  }
  return { ready: true, version, reason: null }
}

/**
 * The game's canvas size, from `package.json`.
 *
 * Godot has `project.godot` to be asked; a web game has no equivalent, and
 * inventing a `starframe.game.json` to hold two numbers would be one more file
 * in a tree people have to read. `package.json` is where a JS project has always
 * kept tool config, it is plain JSON rather than something needing a parser, and
 * it is writable — so an agent asked to "make it widescreen" can actually do it.
 */
export function webViewportOf(root: string): { width: number; height: number } | null {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return null
  try {
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
      starframe?: { viewport?: { width?: unknown; height?: unknown } }
    }
    const width = Number(pkg.starframe?.viewport?.width)
    const height = Number(pkg.starframe?.viewport?.height)
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
    return { width, height }
  } catch {
    return null
  }
}

/** The engine a scaffolded web game declares in its own `package.json`. */
export function webEngineOf(root: string): 'three' | 'phaser' | null {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return null
  try {
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as { starframe?: { engine?: unknown } }
    const engine = pkg.starframe?.engine
    return typeof engine === 'string' && isWebEngine(engine) ? engine : null
  } catch {
    return null
  }
}

export interface WebBuildResult {
  ok: boolean
  outDir: string
  durationMs: number
}

/**
 * Bundle the game and assemble the page.
 *
 * Two steps, in this order, because the second one is allowed to fail loudly and
 * the first is not: everything in `public/` is copied verbatim, then the
 * TypeScript is bundled next to it. A build that half-succeeded would leave a
 * page pointing at a stale bundle — which runs, and shows you the game you had
 * before your edit, which is the single most confusing outcome available. So a
 * failed bundle is reported as a failure with esbuild's own diagnostics, and the
 * old `bundle.js` is what stays on disk rather than a truncated new one.
 *
 * Deliberately NOT typechecked. esbuild strips types without reading them, and
 * that is the right trade here: the loop is "ask, watch it change, play", and a
 * type error in a file the agent is midway through writing should not be able to
 * stop you seeing the frame. Run `tsc --noEmit` yourself when you want the other
 * kind of answer — the scaffold ships a tsconfig set up for exactly that.
 */
export async function buildWeb(
  engine: string,
  root: string,
  outAbsDir: string,
  onLog: (line: string) => void,
  signal?: AbortSignal,
): Promise<WebBuildResult> {
  const started = Date.now()
  const spec = WEB_ENGINES.find((e) => e.key === engine)
  const done = (ok: boolean): WebBuildResult => ({
    ok,
    outDir: outAbsDir,
    durationMs: Date.now() - started,
  })

  if (!spec) {
    onLog(`${engine} is not a web engine\n`)
    return done(false)
  }

  const entry = join(root, ENTRY)
  if (!existsSync(entry)) {
    onLog(`no entry point: ${ENTRY} does not exist in this repo\n`)
    return done(false)
  }

  mkdirSync(outAbsDir, { recursive: true })

  const pub = join(root, PUBLIC_DIR)
  if (existsSync(pub)) {
    onLog(`$ copy ${PUBLIC_DIR}/ → ${basename(outAbsDir)}/\n`)
    cpSync(pub, outAbsDir, { recursive: true, dereference: true })
  } else {
    onLog(`warning: no ${PUBLIC_DIR}/ directory — there is no index.html to serve\n`)
  }

  if (signal?.aborted) return done(false)

  const nodePaths = [nodeModulesHolding(spec.pkg), nodeModulesHolding('esbuild')].filter(
    (p): p is string => p !== null,
  )

  onLog(`$ esbuild ${ENTRY} → ${BUNDLE}  (${spec.label}, esbuild ${esbuildVersion})\n`)

  try {
    const result = await esbuild({
      entryPoints: [entry],
      outfile: join(outAbsDir, BUNDLE),
      bundle: true,
      format: 'esm',
      target: 'es2022',
      platform: 'browser',
      // Minified and mapped, which sounds like a production setting and is
      // actually the debuggable one here. Unminified, Phaser's bundle is 5MB and
      // an inline map takes it to 20 — every rebuild then costs the browser a
      // fifth of a second of parsing before the first frame, on the loop this
      // product is built around. Minified it is ~1MB, and the separate .map is
      // only fetched when devtools are open, at which point you get the original
      // TypeScript with the original names. Small for playing, whole for looking.
      minify: true,
      sourcemap: 'linked',
      absWorkingDir: root,
      // Starframe's own copies of three/phaser, consulted only if the game repo
      // does not have its own. See the note at the top of this file.
      nodePaths,
      logLevel: 'silent',
      loader: { '.glsl': 'text', '.vert': 'text', '.frag': 'text' },
    })

    const notes = await formatMessages(result.warnings, { kind: 'warning', color: false })
    for (const n of notes) onLog(`${n}\n`)
  } catch (err) {
    const errors = (err as { errors?: unknown }).errors
    if (Array.isArray(errors)) {
      const text = await formatMessages(errors as Parameters<typeof formatMessages>[0], {
        kind: 'error',
        color: false,
      })
      for (const t of text) onLog(`${t}\n`)
    } else {
      onLog(`ERROR ${err instanceof Error ? err.message : String(err)}\n`)
    }
    return done(false)
  }

  if (signal?.aborted) return done(false)

  // Same rule as the Godot exporter: the artifact decides, not an exit code.
  const ok = existsSync(join(outAbsDir, BUNDLE)) && existsSync(join(outAbsDir, 'index.html'))
  if (!ok) onLog('\nthe bundle was written but there is no index.html to load it\n')
  else onLog('\n[ DONE ] bundle\n')
  return done(ok)
}
