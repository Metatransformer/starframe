import { readBaseline, compare } from '../baseline.js'
import { readConfig, CONFIG_FILE, LAYER_LABEL, LAYERS, MVP_LAYERS, type Layer } from '../config.js'
import { ADAPTERS } from '../engines.js'
import { evaluate, unadoptedDebt } from '../rules.js'
import { BOLD, DIM, GREEN, OFF, RED, YELLOW, err, say } from '../ui.js'

/**
 * `starframe status` — the debt board.
 *
 * This is the à la carte on-ramp, and the reason it is a command rather than a
 * nag. You may decline any layer; the tool keeps counting what declining costs
 * and shows you the number in the tool you already opened for something else.
 * Complete is the destination, à la carte is how anyone gets started.
 *
 * The distance to zero on adopted layers is printed too. Grandfathered mess is
 * never forgiven, only quantified — the same property that makes the baseline a
 * ratchet rather than an amnesty.
 */
export function status(root: string): number {
  const cfg = readConfig(root)
  if (!cfg) {
    err(`${RED}no ${CONFIG_FILE}${OFF} — run \`starframe init\` first`)
    return 2
  }

  const a = ADAPTERS[cfg.engine]
  say(`${BOLD}${cfg.project}${OFF} ${DIM}· ${a.label}${OFF}`)
  say()

  const results = evaluate(root, cfg)
  const verdicts = compare(results, readBaseline(root))

  say(`${BOLD}ADOPTED${OFF}`)
  if (verdicts.length === 0) {
    say(`  ${DIM}nothing yet${OFF}`)
  }
  for (const v of verdicts) {
    const r = results.find((x) => x.id === v.id)
    const layer = LAYER_LABEL[r?.layer ?? 'canon']
    if (r?.error) {
      say(`  ${RED}!${OFF} ${layer.padEnd(10)} ${v.id.padEnd(16)} ${RED}cannot run${OFF} ${DIM}${r.error.reason}${OFF}`)
      continue
    }
    const mark = v.ok ? `${GREEN}✓${OFF}` : `${RED}✗${OFF}`
    const debt = v.current === 0 ? `${GREEN}clean${OFF}` : `${YELLOW}${v.current} debt${OFF}`
    const reg = v.regression > 0 ? ` ${RED}(+${v.regression} new)${OFF}` : ''
    say(`  ${mark} ${layer.padEnd(10)} ${v.id.padEnd(16)} ${debt}${reg}`)
  }

  const debts = unadoptedDebt(root, cfg)
  const notAdopted = LAYERS.filter((l) => !cfg.adopted.includes(l))
  if (notAdopted.length > 0) {
    say()
    say(`${BOLD}NOT ADOPTED${OFF} ${DIM}— what leaving these ungoverned currently costs${OFF}`)
    for (const l of notAdopted) {
      const d = debts.find((x) => x.layer === l)
      if (d) {
        // Zero is not a warning. A layer that costs nothing to leave ungoverned
        // should not wear the same colour as one that costs 29,013.
        const c = d.count === 0 ? DIM : YELLOW
        say(`  ${c}·${OFF} ${LAYER_LABEL[l].padEnd(10)} ${c}${String(d.count).padStart(6)}${OFF} ${DIM}${d.unit}${OFF}`)
      } else {
        const why = MVP_LAYERS.includes(l as Layer) ? 'available — `starframe adopt`' : 'not implemented yet'
        say(`  ${DIM}·${OFF} ${DIM}${LAYER_LABEL[l].padEnd(10)}        ${why}${OFF}`)
      }
    }
  }

  say()
  const total = verdicts.reduce((n, v) => n + v.current, 0)
  // Split, because they are not the same thing. Everything used to be reported as
  // "grandfathered", including violations ABOVE the baseline — which are the
  // exact ones that are not grandfathered and are currently blocking the push.
  const newly = verdicts.reduce((n, v) => n + v.regression, 0)
  if (total === 0 && verdicts.length > 0) {
    say(`${GREEN}No debt on adopted layers.${OFF}`)
  } else if (verdicts.length > 0) {
    say(`${DIM}${total - newly} grandfathered on adopted layers. The gate fails only when a count goes UP.${OFF}`)
    if (newly > 0) say(`${RED}${newly} above the baseline — \`starframe check\` is failing right now.${OFF}`)
  }
  return 0
}
