import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Adapter } from './engines.js'
import type { Structure } from './config.js'

/** Walk a tree, skipping the adapter's excluded directories. Returns repo-relative paths. */
export function walk(root: string, dir: string, exclude: string[], out: string[] = []): string[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.github') continue
    if (exclude.includes(e.name)) continue
    const full = join(dir, e.name)
    if (e.isDirectory()) walk(root, full, exclude, out)
    else if (e.isFile()) out.push(relative(root, full))
  }
  return out
}

/** Count lines without holding the whole corpus in memory as arrays. */
export function lineCount(path: string): number {
  try {
    const buf = readFileSync(path)
    let n = 0
    for (let i = 0; i < buf.length; i++) if (buf[i] === 0x0a) n++
    // A final line with no trailing newline still counts.
    if (buf.length > 0 && buf[buf.length - 1] !== 0x0a) n++
    return n
  } catch {
    return 0
  }
}

/**
 * Propose the structure map by looking at what the repo already has.
 *
 * IMPORTED, NOT IMPOSED. Every hint is only accepted if the directory actually
 * exists. Starframe learns that this project keeps code in `scripts/`; it never
 * concludes that the project should have used `src/`. That distinction is what
 * makes adoption safe on a repo with 4,087 source files and thousands of
 * `res://` references pointing at their current homes.
 */
export function proposeStructure(root: string, adapter: Adapter): Structure {
  const pick = (hints: string[]): string[] => hints.filter((h) => existsSync(join(root, h)) && isDir(join(root, h)))
  return {
    code: discoverCodeRoots(root, adapter),
    docs: pick(adapter.docHints),
    world: pick(adapter.worldHints),
    assets: pick(adapter.assetHints),
  }
}

/**
 * Find every top-level directory that actually holds source for this engine.
 *
 * Hints alone are not enough, and getting this wrong is not cosmetic. Valenfeld
 * keeps `.gd` in `scripts/` AND `tools/`, so a hint-only map named `scripts` and
 * baselined 2,003 "misplaced" files — a rule with a baseline that size enforces
 * nothing, because the number it would have to exceed is meaningless.
 *
 * IMPORTED, NOT IMPOSED, taken literally: the placement rule is seeded from where
 * this project actually puts source, so it starts near zero and then genuinely
 * catches a new file appearing somewhere new. A rule is only worth having if its
 * baseline is small enough that crossing it means something.
 */
function discoverCodeRoots(root: string, adapter: Adapter): string[] {
  if (!adapter.ext) return []
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  const roots: string[] = []
  for (const e of entries) {
    if (!e.isDirectory()) continue
    if (e.name.startsWith('.') || adapter.exclude.includes(e.name)) continue
    const files = walk(root, join(root, e.name), adapter.exclude)
    if (files.some((f) => f.endsWith(adapter.ext))) roots.push(e.name)
  }
  return roots
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/** True when `rel` sits under one of `roots` (or roots is empty, meaning unrestricted). */
export function under(rel: string, roots: string[]): boolean {
  if (roots.length === 0) return true
  const norm = rel.split(sep).join('/')
  return roots.some((r) => norm === r || norm.startsWith(r.replace(/\/$/, '') + '/'))
}

/** Parse YAML-ish frontmatter keys from a markdown file. Keys only — values are not needed to check presence. */
export function frontmatterKeys(path: string): Set<string> | null {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return null
  }
  if (!text.startsWith('---')) return null
  const end = text.indexOf('\n---', 3)
  if (end === -1) return null
  const keys = new Set<string>()
  for (const line of text.slice(3, end).split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:/.exec(line)
    if (m && m[1]) keys.add(m[1])
  }
  return keys
}
