import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { initRepo, type InitResult } from '@starframe/cli/repo'
import { gameTemplate, templatesFor } from './scaffold.js'
import { NAME_TOKEN, SLUG_TOKEN, type GameTemplate } from './template.js'
import { isWebEngine } from './web.js'

export { FileDenied, RepoFiles, type FileNode } from './files.js'
export {
  buildForWeb,
  detectEngine,
  engineLabel,
  engineStatus,
  viewportFor,
  type EngineStatus,
} from './engine.js'
export { openInBrowser, runGodot, type NativeRun } from './native.js'
export { isWebEngine, WEB_ENGINES } from './web.js'
export {
  exportWeb,
  godotStatus,
  viewportOf,
  WEB_BUILD_DIR,
  type ExportResult,
  type GodotStatus,
} from './godot.js'
export { GAME_TEMPLATES, gameTemplate, templatesFor } from './scaffold.js'
export type { GameTemplate } from './template.js'

/**
 * Making a game exist on disk.
 *
 * The ordering in `create` is the whole design and it is not arbitrary. Starframe
 * has always had an ordering trap: `starframe init` records your structure once
 * and never re-discovers it, so running it on an empty directory permanently
 * baselines a project with no code in it. From a terminal that is a footgun with
 * a workaround. From a "New game" button it would be the default experience.
 *
 * So: write every scaffold file FIRST, then init. By the time the gate is
 * registered there is a `project.godot` to detect and a `scripts/` to map, which
 * is why a game made in the studio comes out with L7 CODE governed and a
 * baseline of zero — governed from the first prompt, with no mess to grandfather
 * because there has not been time to make any.
 */

export interface EngineOption {
  key: string
  label: string
  /** False when we cannot build for it yet — shown, but not offered. */
  available: boolean
  note: string
  templates: Array<{ key: string; label: string; description: string; firstFrame: string }>
}

/** Where games go unless the user says otherwise. */
export const defaultGamesDir = (): string =>
  process.env.STARFRAME_GAMES ?? join(homedir(), 'Starframe')

export function engines(): EngineOption[] {
  const scaffoldable = (key: string, label: string, note: string): EngineOption => ({
    key,
    label,
    available: true,
    note,
    templates: templatesFor(key).map((t) => ({
      key: t.key,
      label: t.label,
      description: t.description,
      firstFrame: t.firstFrame,
    })),
  })

  return [
    scaffoldable('godot', 'Godot 4', 'GDScript, exports to the web in about three seconds'),
    scaffoldable(
      'three',
      'three.js (TypeScript)',
      '3D in the browser. No install, no toolchain — it builds in a tenth of a second',
    ),
    scaffoldable(
      'phaser',
      'Phaser (TypeScript)',
      '2D with arcade physics built in. No install, no toolchain',
    ),
    // Listed rather than hidden. "Unity is coming" is a different claim from
    // silence, and silence is what makes people assume it never will.
    {
      key: 'unity',
      label: 'Unity',
      available: false,
      note: 'Starframe can already govern a Unity repo — it cannot scaffold or run one yet',
      templates: [],
    },
    {
      key: 'unreal',
      label: 'Unreal',
      available: false,
      note: 'Governed only. No scaffold, no web export.',
      templates: [],
    },
  ]
}

export class ForgeError extends Error {
  readonly code: string
  constructor(message: string, code = 'forge_error') {
    super(message)
    this.name = 'ForgeError'
    this.code = code
  }
}

/** `Valenfeld: The Long Winter` → `valenfeld-the-long-winter`. */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'game'
}

/**
 * Pick a directory that does not collide.
 *
 * Silently writing into an existing directory is how you scaffold over somebody's
 * work, so a taken name becomes `game-2` rather than a merge.
 */
function freePath(parent: string, slug: string): string {
  let candidate = join(parent, slug)
  let n = 2
  while (existsSync(candidate)) {
    candidate = join(parent, `${slug}-${n}`)
    n += 1
  }
  return candidate
}

export interface CreateResult {
  root: string
  engine: string
  template: GameTemplate
  init: InitResult
  git: boolean
}

export interface CreateOptions {
  name: string
  engine: string
  template: string
  /** Absolute parent directory. Defaults to ~/Starframe. */
  location?: string | null
}

export function createGame(opts: CreateOptions): CreateResult {
  const template = gameTemplate(opts.template)
  if (!template) throw new ForgeError(`no such template: ${opts.template}`, 'bad_request')

  // The template decides the engine, and the request has to agree with it.
  // Checked rather than inferred because the two arrive from different inputs in
  // the picker, and a mismatch means the UI is out of step — silently scaffolding
  // whichever one happened to be second would be the worst way to find that out.
  if (template.engine !== opts.engine) {
    throw new ForgeError(
      `${template.label} is a ${template.engine} template, not ${opts.engine}`,
      'bad_request',
    )
  }
  if (opts.engine !== 'godot' && !isWebEngine(opts.engine)) {
    throw new ForgeError(
      `Starframe cannot scaffold a ${opts.engine} project yet — create it in the editor, then link it on the Adoption surface`,
      'engine_unsupported',
    )
  }

  const parent = opts.location?.trim() ? resolve(opts.location.trim()) : defaultGamesDir()
  if (!isAbsolute(parent)) throw new ForgeError('the location must be an absolute path', 'bad_request')

  // A location that exists but is not a directory, or is not writable, should
  // fail here with its own name on it — not three steps later as a confusing
  // scaffold error.
  mkdirSync(parent, { recursive: true })
  if (!readdirSync(parent, { withFileTypes: true })) {
    throw new ForgeError(`${parent} is not a readable directory`, 'bad_request')
  }

  const root = freePath(parent, slugify(opts.name))
  mkdirSync(root, { recursive: true })

  // 1. Every file, before anything looks at the directory.
  const slug = root.slice(root.lastIndexOf(sep) + 1)
  for (const [rel, content] of Object.entries(template.files)) {
    const abs = join(root, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, personalise(content, rel, opts.name, slug), 'utf8')
  }

  // 2. Git, because the gate is a pre-push hook and a hook needs a repo. A
  //    machine without git still gets a working game — it just gets no gate,
  //    and `init` below reports that rather than failing.
  const git = spawnSync('git', ['init', '--quiet'], { cwd: root, shell: false }).status === 0
  if (git) {
    spawnSync('git', ['add', '-A'], { cwd: root, shell: false })
    spawnSync(
      'git',
      ['-c', 'user.name=Starframe', '-c', 'user.email=studio@starframe.local', 'commit', '-q', '-m', `scaffold: a new ${template.engine} game`],
      { cwd: root, shell: false },
    )
  }

  // 3. Now init sees a real Godot project with real scripts in it.
  const init = initRepo(root)

  return { root, engine: opts.engine, template, init, git }
}

/**
 * Put the game's name and slug into a scaffold file, escaped for that file.
 *
 * One name, three quoting regimes. `Ash & Ember: "The Long Winter"` has to
 * survive being a Godot cfg string, a JSON string value and an HTML title, and
 * the escape that is right for one mangles the others — a raw `&` is fine in
 * cfg and wrong in HTML, a raw `"` breaks all three differently. Getting this
 * wrong produces a project that will not open, from a name someone was entitled
 * to type, so it is decided by file type rather than hoped for.
 */
function personalise(content: string, rel: string, name: string, slug: string): string {
  const dot = rel.lastIndexOf('.')
  const ext = dot === -1 ? '' : rel.slice(dot).toLowerCase()
  const escaped =
    ext === '.json'
      ? JSON.stringify(name).slice(1, -1)
      : ext === '.html'
        ? escapeHtml(name)
        : ext === '.md'
          ? name
          : escapeCfg(name)
  return content.replaceAll(NAME_TOKEN, escaped).replaceAll(SLUG_TOKEN, slug)
}

/** `"` and `\` are the only characters that break a Godot cfg string. */
const escapeCfg = (s: string): string => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
