import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { NEVER_GRANDFATHERED, takeBaseline, writeBaseline } from '../baseline.js'
import { Config, LAYER_LABEL, readConfig, writeConfig, type Layer } from '../config.js'
import { ADAPTERS, detectEngine } from '../engines.js'
import { wireGate } from '../gate.js'
import { evaluate } from '../rules.js'
import { proposeStructure } from '../scan.js'
import { tuneIn } from '../tunein.js'
import { BOLD, DIM, GREEN, OFF, RED, YELLOW, say } from '../ui.js'

/** Project checkers we know how to defer to, rather than reimplement. */
const KNOWN_CHECKERS: { file: string; cmd: string[]; note: string }[] = [
  {
    file: 'tools/doc_authority.py',
    cmd: ['python3', 'tools/doc_authority.py', 'check'],
    note: 'encodes `replaces:` enforcement (THE TEETH) against this corpus already',
  },
]

/**
 * `starframe init` — import, map, tune in, baseline, register.
 *
 * The whole command is designed around one constraint: it must be safe to run on
 * a repo with thousands of source files and a working game, and the game must
 * still run afterwards. So it never moves a file, never rewrites source, and
 * never turns a rule on that the repo does not already satisfy. Everything it
 * writes is config, and deleting what it wrote removes it completely.
 */
export function init(root: string, opts: { dryRun: boolean; layers: Layer[] | null }): number {
  const existing = readConfig(root)
  const engine = detectEngine(root)
  const a = ADAPTERS[engine]
  const project = basename(root)

  say(`${BOLD}starframe init${OFF} ${DIM}${root}${OFF}`)
  if (opts.dryRun) say(`${YELLOW}dry run — nothing will be written${OFF}`)
  say()

  // 1 IMPORT
  say(`${BOLD}1 import${OFF}`)
  say(`  engine: ${GREEN}${a.label}${OFF}`)
  if (engine === 'none') {
    say(`  ${DIM}no engine marker found (project.godot / ProjectSettings / *.uproject)${OFF}`)
  }
  const found: string[] = []
  for (const k of KNOWN_CHECKERS) if (existsSync(join(root, k.file))) found.push(k.file)
  if (found.length > 0) {
    for (const f of found) say(`  found ${GREEN}${f}${OFF} ${DIM}— will shell out to it, not replace it${OFF}`)
  }

  // 2 MAP — imported, never imposed. This is what keeps compilation safe.
  say()
  say(`${BOLD}2 map${OFF} ${DIM}structure is recorded as it is; nothing is moved${OFF}`)
  const structure = existing?.structure ?? proposeStructure(root, a)
  for (const k of ['code', 'docs', 'world', 'assets'] as const) {
    const v = structure[k]
    say(`  ${k.padEnd(7)} ${v.length > 0 ? v.join(', ') : DIM + '(none found)' + OFF}`)
  }
  if (a.ext) say(`  ${DIM}${a.relocationHazard}${OFF}`)

  const checker = KNOWN_CHECKERS.find((k) => existsSync(join(root, k.file)))
  const adopted: Layer[] = opts.layers ?? defaultLayers(structure, engine)

  const cfg: Config = {
    version: 1,
    project,
    engine,
    structure,
    adopted,
    rules: {
      ...(adopted.includes('canon')
        ? { canon: { requiredFields: ['authority'], externalCheck: checker?.cmd ?? null, recurse: false } }
        : {}),
      ...(adopted.includes('code') && a.ext
        ? { code: { ext: a.ext, maxLines: 500, roots: structure.code, exclude: [] } }
        : {}),
      ...(adopted.includes('agent') ? { agent: { file: 'CLAUDE.md', marker: '## Starframe' } } : {}),
    },
  }

  // 3 TUNE IN — the delivery mechanism. Without this the agent cannot act on any
  // of the above, and every later migration step is manual.
  say()
  say(`${BOLD}3 tune in${OFF} ${DIM}the agent is the executor; this is how it learns the system${OFF}`)
  const t = tuneIn(root, cfg, opts)
  const verb = opts.dryRun && t.action !== 'unchanged' ? `would be ${t.action}` : t.action
  say(`  ${t.action === 'unchanged' ? DIM + '=' : opts.dryRun ? YELLOW + '·' : GREEN + '✓'}${OFF} ${t.file} ${DIM}${verb}${OFF}`)

  // 4 BASELINE — count the mess, commit it, gate on regression only.
  say()
  say(`${BOLD}4 baseline${OFF} ${DIM}existing violations are grandfathered so this is green on day one${OFF}`)
  const results = evaluate(root, cfg)
  let blocked = false
  for (const r of results) {
    if (r.error) {
      say(`  ${RED}!${OFF} ${r.id}: ${r.error.reason}`)
      say(`    ${r.error.remediation}`)
      blocked = true
      continue
    }
    const n = r.violations.length
    const state =
      n === 0
        ? `${GREEN}clean${OFF}`
        : NEVER_GRANDFATHERED.has(r.id)
          ? `${YELLOW}${n} — never grandfathered, baselined at 0${OFF}`
          : `${YELLOW}${n} grandfathered${OFF}`
    say(`  ${LAYER_LABEL[r.layer].padEnd(10)} ${r.id.padEnd(16)} ${state}`)
  }
  const baseline = takeBaseline(results, new Date().toISOString().slice(0, 10), 'recorded by `starframe init`')

  // 5 REGISTER
  say()
  say(`${BOLD}5 register${OFF}`)
  const wiring = wireGate(root, { dryRun: opts.dryRun, externalCheck: cfg.rules.canon?.externalCheck ?? null })
  // A dry run that reports work in the past tense is lying about what it did.
  const mark = opts.dryRun ? `${YELLOW}would${OFF}` : `${GREEN}✓${OFF}`
  switch (wiring.kind) {
    case 'registered':
      say(`  ${mark} ${wiring.detail}`)
      break
    case 'generated':
      say(`  ${mark} ${wiring.detail} ${DIM}(pre-push — the rules are branch-scoped)${OFF}`)
      break
    case 'already':
      say(`  ${DIM}=${OFF} ${wiring.detail}`)
      break
    case 'refused':
      say(`  ${YELLOW}!${OFF} ${wiring.detail}`)
      say(`  ${wiring.remedy}`)
      break
  }

  if (!opts.dryRun) {
    writeConfig(root, cfg)
    writeBaseline(root, baseline)
  }

  say()
  if (blocked) {
    say(`${RED}init incomplete${OFF} — a check could not run. Fix the remediation above and re-run.`)
    return 1
  }
  say(opts.dryRun ? `${YELLOW}${BOLD}dry run complete${OFF} — nothing was written` : `${GREEN}${BOLD}ready${OFF}`)
  say(`  adopted: ${adopted.map((l) => LAYER_LABEL[l]).join(' · ')}`)
  say(`  ${DIM}${opts.dryRun ? 'would write' : 'wrote'} starframe.json, starframe-baseline.json, ${t.file}${OFF}`)
  say(`  ${DIM}nothing was moved. deleting those files removes starframe completely.${OFF}`)
  say()
  say(`  next: ${BOLD}starframe status${OFF} ${DIM}to see what the ungoverned layers cost${OFF}`)
  return 0
}

/**
 * Adopt only what the repo can actually satisfy today.
 *
 * Turning on a layer that is immediately red teaches the user to ignore the tool
 * on the first run, which is the one run that decides whether they keep it. Code
 * is only adopted when there is a mapped root to scope it to.
 */
function defaultLayers(structure: { code: string[]; docs: string[] }, engine: string): Layer[] {
  const out: Layer[] = ['agent']
  if (structure.docs.length > 0) out.unshift('canon')
  if (structure.code.length > 0 && engine !== 'none') out.push('code')
  return out
}
