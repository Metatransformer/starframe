import { compare, readBaseline } from './baseline.js'
import { LAYERS, LAYER_LABEL, MVP_LAYERS, readConfig, type Layer } from './config.js'
import { ADAPTERS } from './engines.js'
import { evaluate, unadoptedDebt } from './rules.js'

/**
 * ONE adoption view-model, rendered by both the terminal and the studio.
 *
 * The alternative — `status` formatting its own numbers and the web app
 * computing its own — is how a debt board and a CLI end up disagreeing about
 * how much debt you have, which destroys the only thing either is for. The
 * shapes below are the contract; the renderers only choose typography.
 */
export type Rung = {
  layer: Layer
  label: string
  /** Governed by an adopted rule right now. */
  governed: boolean
  /** Starframe cannot evaluate this layer yet — honest, not zero. */
  implemented: boolean
  /** What this layer covers, or what it currently costs, in that layer's own units. */
  what: string
  /**
   * The price of this rung, in its own units. NEVER a ratio and never a
   * percentage: a percentage implies a target of 100%, which turns every
   * declined layer into a red mark and contradicts the premise that you may
   * take or leave any layer. `null` means nothing to price.
   */
  amount: number | null
  /** True when a governed rung is at zero — the only place we say "clean". */
  clean: boolean
  /** Violations above the committed baseline. Non-zero means the gate is red. */
  regression: number
}

export type Adoption = {
  project: string
  engine: string
  engineLabel: string
  rungs: Rung[]
  /** Grandfathered violations across adopted layers. Debt, not a score. */
  grandfathered: number
  /** True when every adopted rule is at or under its baseline. */
  green: boolean
}

const COVERS: Record<Layer, string> = {
  canon: 'design docs carry authority',
  style: 'art direction',
  world: 'lore, characters, places, quests',
  systems: 'data-driven content',
  space: 'biomes and level types',
  assets: 'concepts, textures, meshes',
  work: 'the board',
  code: 'where systems live, and how big they get',
  agent: 'the agent instruction layer',
}

/**
 * Build the ladder for a repo.
 *
 * Ordinal on purpose: L0..L8 is a climb, so ungoverned rungs sit in the same
 * column as governed ones rather than in a separate "not adopted" table. Debt
 * you have to navigate to is debt you stop seeing.
 */
export function adoption(root: string): Adoption | null {
  const cfg = readConfig(root)
  if (!cfg) return null

  const results = evaluate(root, cfg)
  const verdicts = compare(results, readBaseline(root))
  const debts = unadoptedDebt(root, cfg)

  const rungs: Rung[] = LAYERS.map((layer) => {
    const mine = results.filter((r) => r.layer === layer)
    const governed = cfg.adopted.includes(layer)

    if (governed && mine.length > 0) {
      const vs = verdicts.filter((v) => mine.some((r) => r.id === v.id))
      const amount = vs.reduce((n, v) => n + v.current, 0)
      return {
        layer,
        label: LAYER_LABEL[layer],
        governed: true,
        implemented: true,
        what: mine.map((r) => r.label).join(' · '),
        amount,
        clean: amount === 0,
        regression: vs.reduce((n, v) => n + v.regression, 0),
      }
    }

    const debt = debts.find((d) => d.layer === layer)
    const implemented = MVP_LAYERS.includes(layer) || debt !== undefined
    return {
      layer,
      label: LAYER_LABEL[layer],
      governed: false,
      implemented,
      what: debt ? debt.unit : implemented ? COVERS[layer] : 'not implemented yet',
      amount: debt ? debt.count : null,
      clean: false,
      regression: 0,
    }
  })

  return {
    project: cfg.project,
    engine: cfg.engine,
    engineLabel: ADAPTERS[cfg.engine].label,
    rungs,
    grandfathered: verdicts.reduce((n, v) => n + v.current, 0),
    green: verdicts.every((v) => v.ok),
  }
}
