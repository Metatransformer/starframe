import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { BASELINE_FILE } from './config.js'
import type { RuleResult } from './rules.js'

const Entry = z.object({
  /** How many violations existed when the baseline was taken. */
  count: z.number().int().nonnegative(),
  recorded: z.string(),
  note: z.string().default(''),
})

export const Baseline = z.object({
  _doc: z.array(z.string()).optional(),
  version: z.literal(1),
  rules: z.record(Entry),
})
export type Baseline = z.infer<typeof Baseline>

const DOC = [
  'COMMITTED BASELINE — the adoption ratchet.',
  '',
  'A gate is a boolean, and it stays one. NOTHING IS EVER RECORDED HERE AT GATE TIME.',
  'These numbers change only in a commit whose diff shows old vs new, which is what makes',
  'them a real check instead of a self-updating rubber stamp. A gate that records its own',
  'baseline always passes.',
  '',
  'count   violations that existed when the baseline was taken. `starframe check` fails only',
  '        when the current number is HIGHER. Existing mess is grandfathered, new mess is not.',
  '',
  'Lowering a count is correct and expected — it happens on its own as you fix things, and',
  '`starframe check --tighten` will write the improvement down. RAISING one needs a human to',
  'edit this file and say why in the commit message. `starframe status` prints the distance',
  'to zero as debt on every run, so the mess is never forgiven, only quantified.',
]

export function baselinePath(root: string): string {
  return join(root, BASELINE_FILE)
}

export function readBaseline(root: string): Baseline | null {
  const p = baselinePath(root)
  if (!existsSync(p)) return null
  const parsed = Baseline.safeParse(JSON.parse(readFileSync(p, 'utf8')))
  if (!parsed.success) throw new Error(`${BASELINE_FILE} is invalid: ${parsed.error.issues[0]?.message ?? 'unknown'}`)
  return parsed.data
}

export function writeBaseline(root: string, b: Baseline): void {
  const { _doc, ...rest } = b
  void _doc
  writeFileSync(baselinePath(root), JSON.stringify({ _doc: DOC, ...rest }, null, 2) + '\n')
}

/**
 * Rules that can never be grandfathered, no matter what the tree looks like.
 *
 * Grandfathering is for mess that is expensive to undo — 296 oversized scripts you
 * are not going to rewrite this afternoon. `agent.tunedin` is the opposite: it is
 * one section in one file, `starframe init` writes it, and it is the layer through
 * which the agent reads every other layer. Baselining it at 1 would mean shipping
 * a framework whose delivery mechanism is permanently, legitimately switched off.
 * So it baselines at 0 and the very first `check` tells you to fix it.
 */
export const NEVER_GRANDFATHERED = new Set(['agent.tunedin'])

export function takeBaseline(results: RuleResult[], today: string, note = ''): Baseline {
  const rules: Record<string, z.infer<typeof Entry>> = {}
  for (const r of results) {
    const count = NEVER_GRANDFATHERED.has(r.id) ? 0 : r.violations.length
    rules[r.id] = { count, recorded: today, note }
  }
  return { version: 1, rules }
}

export type Verdict = {
  id: string
  label: string
  baseline: number
  current: number
  /** Violations above the baseline — the ones that actually fail. */
  regression: number
  ok: boolean
  improved: number
}

/**
 * Compare current violations against the committed baseline.
 *
 * The ratchet only counts. It deliberately does NOT try to identify *which*
 * violations are new by matching paths: a rename would then read as one fix plus
 * one new violation, and the honest answer to "is this worse than we agreed" is a
 * number, not a set. Path-level attribution belongs in `check` output, where it
 * helps a human, not in the pass/fail decision, where it would add a way to be
 * subtly wrong.
 */
export function compare(results: RuleResult[], baseline: Baseline | null): Verdict[] {
  return results.map((r) => {
    const base = baseline?.rules[r.id]?.count ?? 0
    const current = r.violations.length
    const regression = Math.max(0, current - base)
    return {
      id: r.id,
      label: r.label,
      baseline: base,
      current,
      regression,
      ok: regression === 0 && r.error === null,
      improved: Math.max(0, base - current),
    }
  })
}
