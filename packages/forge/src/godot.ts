import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Finding, checking and driving the Godot binary.
 *
 * Everything here is about one promise: the button in the Play surface either
 * works, or says exactly which of the three things is missing (binary, export
 * templates, preset). "Build failed" with a spinner is the worst possible
 * outcome, because the three causes have three completely different fixes and
 * only one of them is anything to do with the game.
 */

/** Where the build lands. Inside the repo, and in the scaffold's .gitignore. */
export const WEB_BUILD_DIR = join('.starframe', 'web')

/**
 * The game's own resolution, straight out of `project.godot`.
 *
 * The Play surface needs it to frame the running game at its real shape. Without
 * it the iframe is whatever rectangle the window happens to be, Godot centres a
 * 16:9 game inside a portrait frame, and the result is a picture with black bars
 * sitting on a mat — which defeats the point of having a mat. Read from disk
 * every time rather than cached, because a designer changing the resolution is
 * exactly the moment the frame must change with it.
 */
export function viewportOf(repoPath: string): { width: number; height: number } | null {
  const file = join(repoPath, 'project.godot')
  if (!existsSync(file)) return null
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  const width = Number(text.match(/^window\/size\/viewport_width=(\d+)/m)?.[1])
  const height = Number(text.match(/^window\/size\/viewport_height=(\d+)/m)?.[1])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width, height }
}

export interface GodotStatus {
  /** Absolute path to the binary, or null if we could not find one. */
  binary: string | null
  /** e.g. `4.7.stable.official`. Null when the binary would not answer. */
  version: string | null
  /** Export templates matching `version`. Without these, a web export cannot run. */
  templates: boolean
  ready: boolean
  /** Present when `ready` is false: what to do about it, in one sentence. */
  reason: string | null
}

/**
 * Candidate locations, in priority order.
 *
 * PATH first so a user who installed via Homebrew or their package manager gets
 * the one they chose; the .app bundle second because that is what the official
 * macOS download produces and a lot of people never symlink it.
 */
const CANDIDATES = [
  process.env.GODOT_BIN ?? '',
  '/opt/homebrew/bin/godot',
  '/usr/local/bin/godot',
  '/usr/bin/godot',
  '/Applications/Godot.app/Contents/MacOS/Godot',
  join(homedir(), 'Applications/Godot.app/Contents/MacOS/Godot'),
].filter(Boolean)

function findBinary(): string | null {
  for (const c of CANDIDATES) if (existsSync(c)) return c
  return null
}

const run = (
  bin: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number } = {},
): Promise<{ code: number; out: string }> =>
  new Promise((resolvePromise) => {
    // `shell: false` throughout: no argument here ever comes from a request body,
    // and keeping it that way is easier than proving an escape is correct.
    const child = spawn(bin, args, { cwd: opts.cwd, shell: false })
    let out = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), opts.timeoutMs ?? 20_000)
    child.stdout.on('data', (d: Buffer) => (out += d.toString()))
    child.stderr.on('data', (d: Buffer) => (out += d.toString()))
    child.on('error', (err) => {
      clearTimeout(timer)
      resolvePromise({ code: -1, out: String(err) })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolvePromise({ code: code ?? -1, out })
    })
  })

/** Where the editor keeps export templates, per platform. */
function templateDirs(): string[] {
  const home = homedir()
  return [
    join(home, 'Library/Application Support/Godot/export_templates'),
    join(home, '.local/share/godot/export_templates'),
    join(home, 'AppData/Roaming/Godot/export_templates'),
  ]
}

/**
 * Do templates exist for this build of Godot?
 *
 * Matched on `major.minor` rather than the full version string: 4.7.stable and
 * 4.7.1.stable share templates in practice, and refusing to build because a
 * point release moved is a false negative the user cannot act on.
 */
function hasTemplates(version: string | null): boolean {
  if (!version) return false
  const short = version.split('.').slice(0, 2).join('.')
  for (const dir of templateDirs()) {
    if (!existsSync(dir)) continue
    try {
      if (readdirSync(dir).some((d) => d.startsWith(short))) return true
    } catch {
      /* unreadable is the same as absent */
    }
  }
  return false
}

export async function godotStatus(): Promise<GodotStatus> {
  const binary = findBinary()
  if (!binary) {
    return {
      binary: null,
      version: null,
      templates: false,
      ready: false,
      reason:
        'Godot was not found — install it (brew install godot, or godotengine.org) or set GODOT_BIN to the binary',
    }
  }

  const { code, out } = await run(binary, ['--version'], { timeoutMs: 15_000 })
  const version = code === 0 ? out.trim().split('\n').pop()?.trim() ?? null : null
  if (!version) {
    return { binary, version: null, templates: false, ready: false, reason: `${binary} would not report a version` }
  }

  const templates = hasTemplates(version)
  return {
    binary,
    version,
    templates,
    ready: templates,
    reason: templates
      ? null
      : `Godot ${version} has no export templates installed — open Godot and use Editor → Manage Export Templates`,
  }
}

export interface ExportResult {
  ok: boolean
  /** Repo-relative directory the web build landed in. */
  outDir: string
  durationMs: number
}

/**
 * Export the project to the web, streaming the engine's own log out as it goes.
 *
 * Two passes, and the first one is not optional. On a repo that has never been
 * opened, `--export-release` alone exports before the importer has produced
 * `.godot/`, and the result is a build that loads to a blank canvas — a failure
 * that looks exactly like a game bug. `--import` first costs a few seconds once
 * and nothing on every build after.
 */
export async function exportWeb(
  binary: string,
  root: string,
  onLog: (line: string) => void,
  signal?: AbortSignal,
): Promise<ExportResult> {
  const started = Date.now()
  const outDir = join(root, WEB_BUILD_DIR)
  const outFile = join(outDir, 'index.html')

  // Godot refuses to export into a folder that does not exist — and then exits
  // ZERO, having written nothing. That combination is why success below is
  // decided by the presence of the artifact rather than by the exit code.
  mkdirSync(outDir, { recursive: true })

  const pass = (label: string, args: string[]): Promise<number> =>
    new Promise((resolvePromise) => {
      onLog(`\n$ godot ${args.join(' ')}\n`)
      const child = spawn(binary, args, { cwd: root, shell: false })
      const stop = () => child.kill('SIGKILL')
      signal?.addEventListener('abort', stop, { once: true })

      // Godot writes progress to both streams and paints them with ANSI colour.
      // Stripping it here keeps the panel from rendering escape soup, and keeps
      // the same log usable in a plain terminal.
      const emit = (d: Buffer) => onLog(stripAnsi(d.toString()))
      child.stdout.on('data', emit)
      child.stderr.on('data', emit)
      child.on('error', (err) => {
        onLog(`${label} could not start: ${String(err)}\n`)
        signal?.removeEventListener('abort', stop)
        resolvePromise(-1)
      })
      child.on('close', (code) => {
        signal?.removeEventListener('abort', stop)
        resolvePromise(code ?? -1)
      })
    })

  await pass('import', ['--headless', '--path', root, '--import'])
  if (signal?.aborted) return { ok: false, outDir: WEB_BUILD_DIR, durationMs: Date.now() - started }

  const code = await pass('export', ['--headless', '--path', root, '--export-release', 'Web', outFile])

  // Godot exits non-zero on warnings it considers non-fatal, so the artifact is
  // the source of truth about whether there is something to play.
  const ok = existsSync(outFile) && existsSync(join(root, WEB_BUILD_DIR, 'index.wasm'))
  if (!ok && code === 0) onLog('\nexport reported success but produced no index.wasm\n')

  return { ok, outDir: WEB_BUILD_DIR, durationMs: Date.now() - started }
}

// eslint-disable-next-line no-control-regex
const ANSI = /\[[0-9;]*m/g
const stripAnsi = (s: string): string => s.replace(ANSI, '')
