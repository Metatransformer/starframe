import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export type Engine = 'godot' | 'unity' | 'unreal' | 'none'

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

export const ADAPTERS: Record<Engine, Adapter> = { godot: GODOT, unity: UNITY, unreal: UNREAL, none: NONE }

/**
 * Detect the engine from its project marker.
 *
 * Detection is by file, never by heuristic: `project.godot` means Godot the way a
 * `package.json` means node. A wrong guess here would pick the wrong source
 * extension and the wrong relocation hazard, so it fails to `none` rather than
 * guessing.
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
  return 'none'
}
