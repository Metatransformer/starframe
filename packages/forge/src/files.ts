import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

/**
 * THE filesystem boundary for agents, and the only way any agent reaches disk.
 *
 * Until this file existed, Starframe had one very good property, written down in
 * TODOS.md: what an agent may write to your game was *structural* — every write
 * went through `assertCanWrite` and the database refused the rest. No prompt and
 * no flag could widen it. Giving an agent file tools spends that property, so it
 * has to be bought back here, in the same currency: this module refuses a path,
 * it does not advise against one.
 *
 * Three gates, all mechanical:
 *
 * 1. CONTAINMENT — every path is resolved and then checked against the repo
 *    root's *realpath*, so `../`, an absolute path, and a symlink pointing out
 *    of the tree all fail identically. Checked on the deepest existing ancestor,
 *    because you cannot realpath a file you are about to create.
 * 2. DENY — a short list of paths that are never writable no matter their
 *    extension. `starframe-baseline.json` is the important one: the gate's whole
 *    integrity rests on the ratchet never being self-recorded, and an agent that
 *    can edit the baseline can make any red gate green.
 * 3. ALLOW — writes must land on a known game file extension. This is a
 *    whitelist and not a blacklist on purpose; the interesting attacks are all
 *    "some extension nobody thought of", and a whitelist has no such hole.
 *
 * Reads are contained but otherwise open: reading is how an agent avoids
 * inventing a function that already exists, and there is nothing in a game repo
 * that is secret from the person whose repo it is.
 */

export class FileDenied extends Error {
  readonly code = 'file_denied'
  constructor(message: string) {
    super(message)
    this.name = 'FileDenied'
  }
}

/**
 * Writable extensions.
 *
 * Godot's own text formats, the languages the supported engines are written in,
 * shaders, the markup a web game is delivered as, and the data formats a game's
 * content actually lives in.
 *
 * What this list is NOT is a sandbox, and it is worth being honest about that
 * rather than letting the shape of a whitelist imply otherwise. A `.gd` file can
 * call `OS.execute`, and a `.ts` file is a program by definition — the moment
 * Starframe let an agent author a game at all, "the agent can cause code to run"
 * stopped being the thing on the other side of this boundary. What is on the
 * other side is CONTAINMENT (nothing outside the repo) and the RATCHET (nothing
 * that makes a red gate green). Those are the two properties this file exists to
 * keep, and they hold for every extension below.
 *
 * Still absent: `.sh`, `.command`, `.bash`. Not because a shell script is more
 * dangerous than the TypeScript next to it, but because no engine here needs one
 * and the pre-push hook is a shell script — keeping the whole class out of reach
 * costs nothing and removes a category of near-miss entirely.
 */
const WRITABLE = new Set([
  // Godot
  '.gd',
  '.tscn',
  '.tres',
  '.gdshader',
  '.gdshaderinc',
  '.gdextension',
  '.cs',
  // Web engines: three.js and Phaser games are TypeScript, delivered as a page.
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.html',
  '.css',
  // Shaders, whoever is running them.
  '.shader',
  '.glsl',
  '.vert',
  '.frag',
  // Data and prose.
  '.json',
  '.jsonc',
  '.md',
  '.txt',
  '.csv',
  '.po',
  '.cfg',
  '.yml',
  '.yaml',
])

/**
 * Writable by exact name, for the handful of extensionless-or-odd files a game
 * genuinely needs edited. `project.godot` carries the input map and the autoload
 * list, so an agent that cannot touch it cannot add a jump button.
 */
const WRITABLE_NAMES = new Set(['project.godot', '.gitignore', '.gitattributes'])

/**
 * Never writable, at any depth. Order of the checks below matters less than the
 * fact that this list is consulted before the allowlist — a `.json` inside
 * `.git/` is still refused.
 */
const DENY_PREFIX = ['.git', '.godot', '.starframe', 'node_modules', '.claude']
const DENY_EXACT = new Set([
  // The ratchet. Self-recording a baseline is the one move that turns the gate
  // into decoration, and it is exactly the move a stuck agent would reach for.
  'starframe-baseline.json',
  // Adoption itself: an agent that can un-adopt a layer can silently stop being
  // governed by it.
  'starframe.json',
  // Its own instructions.
  'CLAUDE.md',
])

/** Directories never worth walking into or showing. */
const HIDDEN_DIRS = new Set(['.git', '.godot', '.starframe', 'node_modules', '.import', '.claude'])

const MAX_WRITE_BYTES = 2 * 1024 * 1024
const MAX_READ_BYTES = 1 * 1024 * 1024

export interface FileNode {
  path: string
  name: string
  dir: boolean
  bytes: number
  children?: FileNode[]
}

/**
 * A repo root, pre-validated once so callers cannot forget.
 *
 * Constructing one asserts the root exists; every method after that is
 * containment-checked against its realpath.
 */
export class RepoFiles {
  private readonly realRoot: string

  constructor(readonly root: string) {
    if (!existsSync(root)) throw new FileDenied(`no such directory: ${root}`)
    this.realRoot = realpathSync(root)
  }

  /**
   * Resolve a repo-relative path to an absolute one, or refuse.
   *
   * The realpath check walks up to the deepest ancestor that actually exists,
   * which is what makes it correct for a file being created: `a/b/new.gd` where
   * only `a/` exists resolves `a/`, and a symlinked `a/` is caught there.
   */
  private resolveInside(rel: string): string {
    if (typeof rel !== 'string' || rel.length === 0) throw new FileDenied('a path is required')
    if (rel.includes('\0')) throw new FileDenied('illegal path')

    const abs = resolve(this.realRoot, rel)

    let probe = abs
    while (!existsSync(probe)) {
      const up = dirname(probe)
      if (up === probe) throw new FileDenied(`path escapes the repo: ${rel}`)
      probe = up
    }
    const realProbe = realpathSync(probe)
    // The trailing separator matters: without it `/repo-evil` passes a
    // `startsWith('/repo')` test.
    if (realProbe !== this.realRoot && !realProbe.startsWith(this.realRoot + sep)) {
      throw new FileDenied(`path escapes the repo: ${rel}`)
    }
    // Re-anchor onto the real root so the returned path is the one we checked.
    const tail = relative(probe, abs)
    return tail ? join(realProbe, tail) : realProbe
  }

  /** Repo-relative, forward-slashed — the form every tool and URL speaks. */
  private rel(abs: string): string {
    return relative(this.realRoot, abs).split(sep).join('/')
  }

  /**
   * Why a path is or is not writable — the same rule `write` enforces, asked
   * rather than tripped over.
   *
   * Exists because the studio's own editor is subject to this list too, and an
   * editor that lets you type into `starframe-baseline.json` for ten minutes and
   * *then* refuses the save has taught you nothing except that it is unreliable.
   * The refusal is correct; discovering it at save time is not.
   */
  writable(rel: string): { ok: boolean; reason: string | null } {
    const parts = rel.split('/').filter(Boolean)
    if (parts.some((p) => p === '..')) {
      return { ok: false, reason: `path escapes the repo: ${rel}` }
    }
    if (parts.some((p) => DENY_PREFIX.includes(p))) {
      return { ok: false, reason: `${rel} is engine or version-control internals — not writable` }
    }
    const name = parts[parts.length - 1] ?? ''
    if (DENY_EXACT.has(name)) {
      return {
        ok: false,
        reason: `${name} is not writable from the studio — it is what makes the gate mean something`,
      }
    }
    if (WRITABLE_NAMES.has(name)) return { ok: true, reason: null }
    const dot = name.lastIndexOf('.')
    const ext = dot === -1 ? '' : name.slice(dot).toLowerCase()
    if (!WRITABLE.has(ext)) {
      return {
        ok: false,
        reason: `${ext || name} is not a writable game file type — allowed: ${[...WRITABLE].join(' ')}`,
      }
    }
    return { ok: true, reason: null }
  }

  private assertWritable(rel: string): void {
    const verdict = this.writable(rel)
    if (!verdict.ok) throw new FileDenied(verdict.reason ?? `${rel} is not writable`)
  }

  /**
   * The whole tree, minus engine cache and VCS.
   *
   * Depth-capped rather than count-capped: a truncated tree that says so is
   * useful, a tree that silently stops at file 500 makes an agent conclude a
   * file does not exist and write a second one.
   */
  tree(maxDepth = 8): FileNode[] {
    const walk = (absDir: string, depth: number): FileNode[] => {
      let entries: string[]
      try {
        entries = readdirSync(absDir)
      } catch {
        return []
      }
      const out: FileNode[] = []
      for (const name of entries.sort()) {
        if (HIDDEN_DIRS.has(name)) continue
        const abs = join(absDir, name)
        let st
        try {
          st = statSync(abs)
        } catch {
          continue
        }
        if (st.isDirectory()) {
          out.push({
            path: this.rel(abs),
            name,
            dir: true,
            bytes: 0,
            children: depth >= maxDepth ? [] : walk(abs, depth + 1),
          })
        } else {
          out.push({ path: this.rel(abs), name, dir: false, bytes: st.size })
        }
      }
      // Directories first, then files — the shape every file tree has, and the
      // one people can scan without reading.
      return out.sort((a, b) => (a.dir === b.dir ? 0 : a.dir ? -1 : 1))
    }
    return walk(this.realRoot, 0)
  }

  /**
   * Containment-check a path and hand back the absolute one, for streaming.
   *
   * Exists because the exported web build is 30MB of wasm that must go down the
   * socket as bytes, not through `read()`'s string. It is read-only and applies
   * the same realpath containment as everything else here — the only thing it
   * skips is the *writability* allowlist, which is why there is no sibling of
   * this method that hands out a path to write to.
   *
   * `within` narrows it further, and the play route passes it. Containment to
   * the repo is not enough there: the tail of that path comes straight off a URL,
   * so `…/play/../../.git/config` is inside the repo and still absolutely not a
   * file the web export should be handing out. Serving a directory means serving
   * only that directory.
   */
  resolveForServe(rel: string, within?: string): string {
    const abs = this.resolveInside(rel)
    if (within === undefined) return abs
    const base = this.resolveInside(within)
    if (abs !== base && !abs.startsWith(base + sep)) {
      throw new FileDenied(`path escapes ${within}: ${rel}`)
    }
    return abs
  }

  read(rel: string): string {
    const abs = this.resolveInside(rel)
    if (!existsSync(abs)) throw new FileDenied(`no such file: ${rel}`)
    const st = statSync(abs)
    if (st.isDirectory()) throw new FileDenied(`${rel} is a directory`)
    if (st.size > MAX_READ_BYTES) {
      throw new FileDenied(`${rel} is ${st.size} bytes — too large to read as text`)
    }
    return readFileSync(abs, 'utf8')
  }

  write(rel: string, content: string): { path: string; bytes: number; created: boolean } {
    const abs = this.resolveInside(rel)
    const normalized = this.rel(abs)
    this.assertWritable(normalized)
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      throw new FileDenied(`refusing to write more than ${MAX_WRITE_BYTES} bytes to ${rel}`)
    }
    const created = !existsSync(abs)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content, 'utf8')
    return { path: normalized, bytes: Buffer.byteLength(content, 'utf8'), created }
  }

  /**
   * Files only, never directories.
   *
   * A recursive directory delete is the single most destructive thing a confused
   * agent can do, and no game-authoring task needs it. Removing the capability
   * is cheaper than trusting every future prompt not to reach for it.
   */
  remove(rel: string): { path: string } {
    const abs = this.resolveInside(rel)
    const normalized = this.rel(abs)
    this.assertWritable(normalized)
    if (!existsSync(abs)) throw new FileDenied(`no such file: ${rel}`)
    if (statSync(abs).isDirectory()) {
      throw new FileDenied(`${rel} is a directory — Starframe never deletes directories`)
    }
    rmSync(abs)
    return { path: normalized }
  }

  /** Plain substring grep across text files. Enough to find a function; no regex DoS. */
  search(needle: string, limit = 60): Array<{ path: string; line: number; text: string }> {
    if (!needle.trim()) throw new FileDenied('a search needs something to search for')
    const hits: Array<{ path: string; line: number; text: string }> = []
    const lower = needle.toLowerCase()

    const flat = (nodes: FileNode[]): FileNode[] =>
      nodes.flatMap((n) => (n.dir ? flat(n.children ?? []) : [n]))

    for (const node of flat(this.tree())) {
      if (hits.length >= limit) break
      if (node.bytes > MAX_READ_BYTES) continue
      let text: string
      try {
        text = readFileSync(join(this.realRoot, node.path), 'utf8')
      } catch {
        continue
      }
      if (!text.toLowerCase().includes(lower)) continue
      text.split('\n').forEach((line, i) => {
        if (hits.length >= limit) return
        if (line.toLowerCase().includes(lower)) {
          hits.push({ path: node.path, line: i + 1, text: line.trim().slice(0, 200) })
        }
      })
    }
    return hits
  }
}
