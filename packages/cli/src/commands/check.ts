import { readBaseline, takeBaseline, writeBaseline, compare } from '../baseline.js'
import { readConfig, CONFIG_FILE } from '../config.js'
import { evaluate, newFilesOnBranch } from '../rules.js'
import { BOLD, DIM, GREEN, OFF, RED, YELLOW, err, say } from '../ui.js'

/**
 * `starframe check` — the gate.
 *
 * A GATE IS A BOOLEAN. Exit 0 or not. There is no advisory tier, no
 * informational non-blocking mode, no report-only flag. That rule is inherited
 * verbatim from Valenfeld's `tools/gates/run.py`, and it is load-bearing: an
 * advisory bucket is where every violation quietly goes to live, which is the
 * exact failure this whole framework exists to stop.
 *
 * SILENT WHEN GREEN. One line on success. A gate that prints thousands of lines
 * on a passing run trains you to stop reading it.
 */
export function check(root: string, opts: { tighten: boolean }): number {
  const cfg = readConfig(root)
  if (!cfg) {
    err(`${RED}no ${CONFIG_FILE}${OFF} — run \`starframe init\` first`)
    return 2
  }

  const results = evaluate(root, cfg)
  if (results.length === 0) {
    say(`${DIM}starframe: no layers adopted, nothing to check${OFF}`)
    return 0
  }

  const baseline = readBaseline(root)
  const verdicts = compare(results, baseline)
  const failed = verdicts.filter((v) => !v.ok)
  const byId = new Map(results.map((r) => [r.id, r]))

  if (failed.length === 0) {
    const improved = verdicts.filter((v) => v.improved > 0)
    const debt = verdicts.reduce((n, v) => n + v.current, 0)
    let line = `${GREEN}starframe ok${OFF} ${DIM}${verdicts.length} rules`
    if (debt > 0) line += `, ${debt} grandfathered`
    line += `${OFF}`
    say(line)

    if (improved.length > 0) {
      for (const v of improved) say(`  ${GREEN}improved${OFF} ${v.id}: ${v.baseline} → ${v.current}`)
      if (opts.tighten) {
        // Only ever ratchets DOWN, and only when explicitly asked. The gate never
        // records its own baseline: a check that updates the number it is checking
        // against is a self-updating rubber stamp, not a check.
        const next = takeBaseline(results, new Date().toISOString().slice(0, 10), 'tightened by `starframe check --tighten`')
        writeBaseline(root, next)
        say(`  ${GREEN}baseline tightened${OFF} — commit starframe-baseline.json`)
      } else {
        say(`  ${DIM}run \`starframe check --tighten\` to lock the improvement in${OFF}`)
      }
    }
    return 0
  }

  say(`${RED}${BOLD}starframe FAILED${OFF} — ${failed.length} of ${verdicts.length} rules`)
  say()
  const newOnBranch = newFilesOnBranch(root)
  for (const v of failed) {
    const r = byId.get(v.id)
    if (r?.error) {
      say(`  ${RED}✗${OFF} ${BOLD}${v.id}${OFF}  ${r.error.reason}`)
      say(`    ${YELLOW}could not run this check, which is a failure, not a pass${OFF}`)
      say(`    ${r.error.remediation}`)
      say()
      continue
    }
    say(`  ${RED}✗${OFF} ${BOLD}${v.id}${OFF}  ${v.label}`)
    say(`    ${v.regression} new (baseline ${v.baseline}, now ${v.current})`)

    // Show the files THIS BRANCH added, not every file that trips the rule. The
    // count is what decides pass/fail (see `compare` — path matching would call a
    // rename one fix plus one regression), but a human staring at "1 new" above a
    // list of 18 grandfathered files has been told nothing. Same merge-base scope
    // the doc rules use, so it agrees with what the gate is actually measuring.
    const all = r?.violations ?? []
    const added = newOnBranch ? new Set(newOnBranch) : null
    const likely = added ? all.filter((x) => x.path && added.has(x.path)) : []
    const show = likely.length > 0 ? likely : all
    if (likely.length > 0) say(`    ${DIM}added on this branch:${OFF}`)
    else if (added) say(`    ${DIM}none of these files are new on this branch — an existing file grew into the rule:${OFF}`)

    for (const x of show.slice(0, 10)) {
      say(`      ${x.path ? x.path + '  ' : ''}${DIM}${x.detail.split('\n')[0] ?? ''}${OFF}`)
      if (!x.path && x.detail.includes('\n')) {
        for (const l of x.detail.split('\n').slice(1, 12)) say(`      ${DIM}${l}${OFF}`)
      }
    }
    if (show.length > 10) say(`      ${DIM}… and ${show.length - 10} more${OFF}`)
    say()
  }
  // SHOW THE WAY OUT. A gate that only says no is a gate people learn to route
  // around silently; the escape hatch is named here, in the open, so taking it is
  // a decision on the record rather than a trick you discover on Stack Overflow.
  // The anti-tampering rule lives in the CLAUDE.md tune-in block instead — it is
  // an instruction to the agent, and repeating it here as a scolding aimed at the
  // human who just got blocked is aimed at the wrong reader.
  say(`${DIM}Existing violations are grandfathered by starframe-baseline.json. Only the new ones fail.${OFF}`)
  say(`${DIM}Split it, or push with \`--no-verify\` if this one is deliberate.${OFF}`)
  return 1
}
