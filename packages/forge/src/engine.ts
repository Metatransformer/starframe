import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { exportWeb, godotStatus, viewportOf, WEB_BUILD_DIR } from './godot.js'
import { buildWeb, isWebEngine, webEngineOf, webStatus, webViewportOf, WEB_ENGINES } from './web.js'

/**
 * One question asked of whichever engine this project actually uses.
 *
 * Before this file the Play surface asked `godotStatus()` and the build route
 * spawned the Godot binary, and both were right because there was one engine.
 * Adding two more could have been done by threading an `if` through every one of
 * those call sites; this is the same thing done once, in the place where adding
 * a fourth engine is a matter of adding a case rather than finding six.
 *
 * The important design decision is where the engine comes from. NOT the database
 * column — that records what was asked for at creation time, and it is null on
 * every project made before it existed. The repo on disk is asked instead, by
 * file marker, exactly the way `starframe init` detects an engine: `project.godot`
 * means Godot the way a `package.json` means node. A repo is the only thing that
 * cannot be wrong about what it is.
 */

export interface EngineStatus {
  key: string
  label: string
  /** Engine version, when it can be known. `4.7.stable.official` / `0.185.1`. */
  version: string | null
  /** False when a build would fail for a reason the user has to act on. */
  ready: boolean
  /** Present when `ready` is false: what to do about it, in one sentence. */
  reason: string | null
  /** Absolute path to the engine binary. Null for the bundled web engines. */
  binary: string | null
  /** Whether "run for real" launches a process or hands off to the browser. */
  native: 'process' | 'handoff'
}

// `Godot`, not `Godot 4` — the version travels separately and the badge reads
// "Godot 4.7". The picker calls it "Godot 4" because there the major version is
// the thing being chosen; here it would be said twice.
const LABELS: Record<string, string> = {
  godot: 'Godot',
  three: 'three.js',
  phaser: 'Phaser',
}

export const engineLabel = (key: string): string => LABELS[key] ?? key

/**
 * What engine is this repo?
 *
 * Falls back to the hint (the project's stored engine) only when the directory
 * says nothing — a repo that has not been scaffolded yet, most likely because it
 * was linked rather than created.
 */
export function detectEngine(root: string | null, hint?: string | null): string | null {
  if (root && existsSync(join(root, 'project.godot'))) return 'godot'
  if (root) {
    const web = webEngineOf(root)
    if (web) return web
  }
  return hint ?? null
}

export async function engineStatus(key: string): Promise<EngineStatus> {
  if (isWebEngine(key)) {
    const spec = WEB_ENGINES.find((e) => e.key === key)
    const status = webStatus(key)
    return {
      key,
      label: spec?.label ?? key,
      version: status.version,
      ready: status.ready,
      reason: status.reason,
      binary: null,
      native: 'handoff',
    }
  }

  const godot = await godotStatus()
  return {
    key: 'godot',
    label: engineLabel('godot'),
    version: godot.version,
    ready: godot.ready,
    reason: godot.reason,
    binary: godot.binary,
    native: 'process',
  }
}

/** The game's own resolution, however this engine records it. */
export function viewportFor(key: string, root: string): { width: number; height: number } | null {
  return isWebEngine(key) ? webViewportOf(root) : viewportOf(root)
}

export interface BuildOutcome {
  ok: boolean
  durationMs: number
}

/**
 * Build for the browser, whatever the engine.
 *
 * Both paths land in the same `.starframe/web`, which is what lets one play
 * route, one MIME table and one cache-busting rule serve all three engines. A
 * Godot export and an esbuild bundle have nothing in common except that they
 * produce an `index.html` — and that turns out to be the only thing the surface
 * above them needs them to have in common.
 */
export async function buildForWeb(
  key: string,
  status: EngineStatus,
  root: string,
  onLog: (line: string) => void,
  signal?: AbortSignal,
): Promise<BuildOutcome> {
  if (isWebEngine(key)) {
    const result = await buildWeb(key, root, join(root, WEB_BUILD_DIR), onLog, signal)
    return { ok: result.ok, durationMs: result.durationMs }
  }
  if (!status.binary) return { ok: false, durationMs: 0 }
  const result = await exportWeb(status.binary, root, onLog, signal)
  return { ok: result.ok, durationMs: result.durationMs }
}
