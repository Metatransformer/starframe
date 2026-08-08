import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export type Engine = 'godot' | 'unity' | 'unreal' | 'three' | 'phaser' | 'none'

export type Adapter = {
  engine: Engine
  label: string
  /** Source extension governed by L7. */
  ext: string
  /** Directories that are build output or engine cache — never governed. */
  exclude: string[]
  /** Candidate roots to look for, in priority order, when proposing the structure map. */
  codeHints: string[]
  docHints: string[]
  worldHints: string[]
  assetHints: string[]
  /**
   * Why relocation is forbidden on this engine. Printed by `init` so the rule is
   * understood rather than obeyed.
   */
  relocationHazard: string
}

const GODOT: Adapter = {
  engine: 'godot',
  label: 'Godot',
  ext: '.gd',
  exclude: ['.godot', 'addons', 'build', '.claude', 'node_modules', '.git'],
  codeHints: ['scripts', 'src', 'source'],
  docHints: ['docs', 'doc', 'documentation'],
  worldHints: ['world', 'data', 'resources', 'content'],
  assetHints: ['assets', 'art', 'models', 'textures', 'audio'],
  relocationHazard:
    'moving a .gd breaks preload()/res:// paths, [ext_resource] entries in every .tscn, and the .uid sidecar',
}

const UNITY: Adapter = {
  engine: 'unity',
  label: 'Unity',
  ext: '.cs',
  exclude: ['Library', 'Temp', 'Obj', 'Build', 'Logs', 'node_modules', '.git'],
  codeHints: ['Assets/Scripts', 'Assets/Source', 'Assets/Code'],
  docHints: ['Documentation', 'docs'],
  worldHints: ['Assets/Data', 'Assets/Resources'],
  assetHints: ['Assets/Art', 'Assets/Models', 'Assets/Textures'],
  relocationHazard: 'moving a .cs orphans its .meta GUID, which breaks every scene and prefab reference to it',
}

const UNREAL: Adapter = {
  engine: 'unreal',
  label: 'Unreal',
  ext: '.cpp',
  exclude: ['Binaries', 'Intermediate', 'Saved', 'DerivedDataCache', '.git'],
  codeHints: ['Source'],
  docHints: ['Documentation', 'docs'],
  worldHints: ['Content/Data'],
  assetHints: ['Content'],
  relocationHazard: 'moving a source file breaks module build rules and every hard reference in .uasset packages',
}

/**
 * The TypeScript engines.
 *
 * They share everything except a name, which is itself the point: three.js and
 * Phaser are libraries a game imports, not environments a game lives inside, so
 * the governed layer is `src/**\/*.ts` either way and the hazards are the
 * hazards of any bundled TypeScript project.
 *
 * `node_modules` is excluded rather than merely ignored. A scaffolded game does
 * not have one — Starframe brings its own copy of the library — but a developer
 * who runs `npm install` to get editor types would otherwise hand the baseline
 * forty thousand third-party files to count, and a ratchet measuring somebody
 * else's code is a ratchet nobody can move.
 */
const web = (engine: 'three' | 'phaser', label: string): Adapter => ({
  engine,
  label,
  ext: '.ts',
  exclude: ['node_modules', 'dist', 'build', '.starframe', '.claude', '.git'],
  codeHints: ['src', 'source', 'game'],
  docHints: ['docs', 'doc', 'documentation'],
  worldHints: ['data', 'content', 'levels'],
  // `public` first: the build copies it verbatim, so it is where assets live.
  assetHints: ['public', 'assets', 'art', 'audio', 'textures'],
  relocationHazard:
    'moving a module breaks every relative import that names it, and the bundler resolves those paths at build time rather than reporting them',
})

const THREE: Adapter = web('three', 'three.js')
const PHASER: Adapter = web('phaser', 'Phaser')

const NONE: Adapter = {
  engine: 'none',
  label: 'no engine detected',
  ext: '',
  exclude: ['node_modules', '.git', 'dist', 'build'],
  codeHints: ['src', 'lib', 'scripts'],
  docHints: ['docs'],
  worldHints: ['data', 'content'],
  assetHints: ['assets'],
  relocationHazard: 'relocation is still avoided — Starframe records structure, it does not impose it',
}

export const ADAPTERS: Record<Engine, Adapter> = {
  godot: GODOT,
  unity: UNITY,
  unreal: UNREAL,
  three: THREE,
  phaser: PHASER,
  none: NONE,
}

/**
 * Detect the engine from its project marker.
 *
 * Detection is by file, never by heuristic: `project.godot` means Godot the way a
 * `package.json` means node. A wrong guess here would pick the wrong source
 * extension and the wrong relocation hazard, so it fails to `none` rather than
 * guessing.
 *
 * The web engines are the one case where a marker file is not enough on its own,
 * because every JavaScript project on earth has a `package.json`. So the file is
 * read and the answer has to be written in it — `starframe.engine`, which the
 * scaffold sets. A repo that merely depends on three.js is NOT claimed: it might
 * be a website, a tool, a visualisation, and governing its `src/` as game code
 * would be Starframe asserting something it was never told.
 */
export function detectEngine(root: string): Engine {
  if (existsSync(join(root, 'project.godot'))) return 'godot'
  if (existsSync(join(root, 'ProjectSettings', 'ProjectVersion.txt'))) return 'unity'
  if (existsSync(join(root, 'Assets')) && existsSync(join(root, 'ProjectSettings'))) return 'unity'
  try {
    if (readdirSync(root).some((f) => f.endsWith('.uproject'))) return 'unreal'
  } catch {
    /* unreadable root is handled by the caller */
  }
  const declared = declaredEngine(root)
  if (declared) return declared
  return 'none'
}

/** `starframe.engine` out of a game's own `package.json`, if it says so. */
function declaredEngine(root: string): Engine | null {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return null
  try {
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as { starframe?: { engine?: unknown } }
    const engine = pkg.starframe?.engine
    return engine === 'three' || engine === 'phaser' ? engine : null
  } catch {
    return null
  }
}
