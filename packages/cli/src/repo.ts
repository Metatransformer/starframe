import { NEVER_GRANDFATHERED, takeBaseline, writeBaseline } from './baseline.js'
import { Config, readConfig, writeConfig, type Layer } from './config.js'
import { ADAPTERS, detectEngine } from './engines.js'
import { wireGate } from './gate.js'
import { evaluate } from './rules.js'
import { proposeStructure } from './scan.js'
import { tuneIn } from './tunein.js'

/**
 * `starframe init`, with the printing taken out.
 *
 * The command in `commands/init.ts` is a narrated five-step ritual, and that
 * narration is the point when a human runs it on a repo with 2,000 files — it is
 * how they learn what was recorded and what was grandfathered. The studio needs
 * the same five steps and none of the narration, because there is nobody reading
 * a terminal.
 *
 * Deliberately a separate entry point rather than a `quiet: true` flag on the
 * command: a flag would leave one function answering to two audiences, and the
 * next person to add a `say()` would silently break the API path.
 */
export interface InitResult {
  engine: string
  adopted: Layer[]
  structure: { code: string[]; docs: string[]; world: string[]; assets: string[] }
  /** Per-rule counts as recorded. On a fresh scaffold these are all zero. */
  grandfathered: number
  /** True when the gate is registered and every rule ran. */
  green: boolean
  /** Non-null when a rule could not run at all — the one state worth surfacing. */
  blocked: string | null
  gate: string
}

export function initRepo(root: string, opts: { layers?: Layer[] | null } = {}): InitResult {
  const existing = readConfig(root)
  const engine = detectEngine(root)
  const adapter = ADAPTERS[engine]
  const project = root.split('/').filter(Boolean).pop() ?? 'game'

  // Structure is imported, never imposed — and an already-recorded map is never
  // re-discovered, so re-running this is not a way to quietly relocate anything.
  const structure = existing?.structure ?? proposeStructure(root, adapter)

  const adopted: Layer[] = opts.layers ?? defaultLayers(structure, engine)

  const cfg: Config = {
    version: 1,
    project,
    engine,
    structure,
    adopted,
    rules: {
      ...(adopted.includes('canon')
        ? { canon: { requiredFields: ['authority'], externalCheck: null, recurse: false } }
        : {}),
      ...(adopted.includes('code') && adapter.ext
        ? { code: { ext: adapter.ext, maxLines: 500, roots: structure.code, exclude: [] } }
        : {}),
      ...(adopted.includes('agent') ? { agent: { file: 'CLAUDE.md', marker: '## Starframe' } } : {}),
    },
  }

  tuneIn(root, cfg, { dryRun: false })

  const results = evaluate(root, cfg)
  const blocked = results.find((r) => r.error)?.error?.reason ?? null
  const grandfathered = results.reduce(
    (n, r) => n + (r.error || NEVER_GRANDFATHERED.has(r.id) ? 0 : r.violations.length),
    0,
  )

  const baseline = takeBaseline(
    results,
    new Date().toISOString().slice(0, 10),
    'recorded when the game was created in the studio',
  )

  const wiring = wireGate(root, { dryRun: false, externalCheck: null })

  writeConfig(root, cfg)
  writeBaseline(root, baseline)

  return {
    engine,
    adopted,
    structure,
    grandfathered,
    green: blocked === null && wiring.kind !== 'refused',
    blocked,
    gate: wiring.detail,
  }
}

/** Same rule as the command: never adopt a layer the repo cannot satisfy today. */
function defaultLayers(structure: { code: string[]; docs: string[] }, engine: string): Layer[] {
  const out: Layer[] = ['agent']
  if (structure.docs.length > 0) out.unshift('canon')
  if (structure.code.length > 0 && engine !== 'none') out.push('code')
  return out
}
