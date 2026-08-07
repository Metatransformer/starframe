import { existsSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { Config, Layer } from './config.js'
import { ADAPTERS } from './engines.js'
import { frontmatterKeys, lineCount, under, walk } from './scan.js'
import { git, run } from './shell.js'

export type Violation = { path: string; detail: string }

export type RuleResult = {
  id: string
  layer: Layer
  label: string
  /** Every violation currently in the tree. Baseline decides which of these actually fail. */
  violations: Violation[]
  /**
   * Set when the rule could not be evaluated at all. A rule that cannot run is
   * NOT a passing rule — `check` exits non-zero and prints the remediation.
   */
  error: { reason: string; remediation: string } | null
}

/** Files the current branch ADDED, versus the merge-base. Null when git cannot answer. */
export function newFilesOnBranch(root: string): string[] | null {
  const base =
    git(['merge-base', 'HEAD', 'origin/main'], root) ??
    git(['merge-base', 'HEAD', 'main'], root) ??
    git(['merge-base', 'HEAD', 'origin/master'], root) ??
    git(['merge-base', 'HEAD', 'master'], root)
  if (!base) return null
  const committed = git(['diff', '--name-only', '--diff-filter=A', base, 'HEAD'], root)
  const staged = git(['diff', '--name-only', '--diff-filter=A', '--cached'], root)
  const untracked = git(['ls-files', '--others', '--exclude-standard'], root)
  if (committed === null && staged === null && untracked === null) return null
  const all = [committed ?? '', staged ?? '', untracked ?? ''].join('\n')
  return all.split('\n').map((s) => s.trim()).filter(Boolean)
}

/**
 * L0 CANON — governed docs carry the required frontmatter.
 *
 * When the project already owns a checker (Valenfeld's `doc_authority.py`), we
 * shell out to it rather than reimplementing. That tool encodes `check_new_docs`
 * — a new design doc must name what it `replaces:` and demote it on the same
 * branch — which two prior versions of that project got wrong before landing on
 * merge-base scope. Rewriting it in TypeScript would mean re-deriving a rule that
 * already works, against a corpus it already fits.
 */
function ruleCanon(root: string, cfg: Config): RuleResult[] {
  const rules = cfg.rules.canon
  const out: RuleResult[] = []
  if (!rules) return out

  if (rules.externalCheck) {
    const r = run(rules.externalCheck, root)
    out.push({
      id: 'canon.external',
      layer: 'canon',
      label: `project checker: \`${rules.externalCheck.join(' ')}\``,
      violations: r.ok ? [] : [{ path: '', detail: (r.stdout + r.stderr).trim() || r.reason }],
      error: r.ok || !('remediation' in r) || !r.remediation ? null : { reason: r.reason, remediation: r.remediation },
    })
    return out
  }

  const docRoots = cfg.structure.docs
  const files: string[] = []
  for (const d of docRoots) {
    const abs = join(root, d)
    if (!existsSync(abs)) continue
    for (const f of walk(root, abs, ADAPTERS[cfg.engine].exclude)) {
      if (!f.endsWith('.md')) continue
      if (!rules.recurse && f.split(sep).length > d.split('/').length + 1) continue
      files.push(f)
    }
  }
  const violations: Violation[] = []
  for (const f of files) {
    const keys = frontmatterKeys(join(root, f))
    const missing = rules.requiredFields.filter((k) => !keys?.has(k))
    if (missing.length > 0) violations.push({ path: f, detail: `missing ${missing.join(', ')}` })
  }
  out.push({ id: 'canon.fields', layer: 'canon', label: `docs carry ${rules.requiredFields.join(' + ')}`, violations, error: null })
  return out
}

/**
 * L7 CODE — size budget and placement, on NEW files only.
 *
 * The grandfathering here is not a compromise, it is the lesson this project
 * already paid for: `doc_authority.py:72` records that the absolute count budget
 * did NOT hold, and that the check firing only on newly-added files did. A rule
 * that indicts 4,087 existing files is red on day one and gets disabled by lunch.
 * A rule that says "no NEW file over 500 lines" is green on day one and is never
 * violated again.
 */
function ruleCode(root: string, cfg: Config): RuleResult[] {
  const rules = cfg.rules.code
  if (!rules) return []
  const adapter = ADAPTERS[cfg.engine]
  const exclude = [...adapter.exclude, ...rules.exclude]

  const all = walk(root, root, exclude).filter((f) => f.endsWith(rules.ext))

  const size: Violation[] = []
  const place: Violation[] = []
  for (const f of all) {
    const n = lineCount(join(root, f))
    if (n > rules.maxLines) size.push({ path: f, detail: `${n} lines (budget ${rules.maxLines})` })
    if (!under(f, rules.roots)) place.push({ path: f, detail: `outside ${rules.roots.join(', ')}` })
  }
  return [
    { id: 'code.size', layer: 'code', label: `${rules.ext} files at or under ${rules.maxLines} lines`, violations: size, error: null },
    { id: 'code.placement', layer: 'code', label: `${rules.ext} files under ${rules.roots.join(', ') || '(unrestricted)'}`, violations: place, error: null },
  ]
}

/**
 * L8 AGENT — the instruction layer exists and is tuned in.
 *
 * This is the recursive layer: it governs how the agent reads every other layer,
 * so a stale or missing one silently teaches the wrong conventions everywhere
 * else. It is also the cheapest possible check, which is the point — the layer
 * that matters most costs the least to hold.
 */
function ruleAgent(root: string, cfg: Config): RuleResult[] {
  const rules = cfg.rules.agent
  if (!rules) return []
  const p = join(root, rules.file)
  const violations: Violation[] = []
  if (!existsSync(p)) {
    violations.push({ path: rules.file, detail: 'does not exist' })
  } else if (!readFileSync(p, 'utf8').includes(rules.marker)) {
    violations.push({ path: rules.file, detail: `missing the \`${rules.marker}\` section — re-run \`starframe init\`` })
  }
  return [{ id: 'agent.tunedin', layer: 'agent', label: `${rules.file} carries the Starframe section`, violations, error: null }]
}

export function evaluate(root: string, cfg: Config): RuleResult[] {
  const out: RuleResult[] = []
  if (cfg.adopted.includes('canon')) out.push(...ruleCanon(root, cfg))
  if (cfg.adopted.includes('code')) out.push(...ruleCode(root, cfg))
  if (cfg.adopted.includes('agent')) out.push(...ruleAgent(root, cfg))
  return out
}

/**
 * Debt for a layer the project has NOT adopted.
 *
 * This is the on-ramp. À la carte adoption means you may decline any layer, and
 * the lens keeps counting what declining costs — a number sitting in the tool you
 * already opened for docs, not a nag and not a modal.
 */
export function unadoptedDebt(root: string, cfg: Config): { layer: Layer; count: number; unit: string }[] {
  const adapter = ADAPTERS[cfg.engine]
  const out: { layer: Layer; count: number; unit: string }[] = []
  const has = (l: Layer) => cfg.adopted.includes(l)

  // A count of zero is REPORTED, not suppressed. These rows used to appear only
  // when they found something, which meant a repo with no `world/` directory was
  // indistinguishable from a layer Starframe cannot measure — "we looked and
  // there is nothing" and "we did not look" showed the same way.
  if (!has('code') && adapter.ext) {
    const files = walk(root, root, adapter.exclude).filter((f) => f.endsWith(adapter.ext))
    const big = files.filter((f) => lineCount(join(root, f)) > 500).length
    out.push({ layer: 'code', count: big, unit: `${adapter.ext} files over 500 lines, ungoverned` })
  }
  if (!has('world')) {
    let n = 0
    for (const d of cfg.structure.world) {
      const abs = join(root, d)
      if (existsSync(abs)) n += walk(root, abs, adapter.exclude).filter((f) => f.endsWith('.json')).length
    }
    out.push({ layer: 'world', count: n, unit: 'world/data files, unstamped' })
  }
  if (!has('assets')) {
    let n = 0
    for (const d of cfg.structure.assets) {
      const abs = join(root, d)
      if (existsSync(abs)) n += walk(root, abs, adapter.exclude).length
    }
    out.push({ layer: 'assets', count: n, unit: 'assets, no provenance' })
  }
  return out
}
