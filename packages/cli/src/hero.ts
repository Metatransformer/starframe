import type { Layer } from './config.js'

/**
 * HERO PROJECTS — the feature set, written as something you can run.
 *
 * A hero project is one complete game, described as the ordered sequence of
 * things its developer actually does: write the pitch, name the regions, get the
 * loot table out of code, hand three areas to agents, ship. Every beat names the
 * Starframe capability it needs, and every capability declares whether it exists.
 *
 * The point is that the roadmap stops being an opinion. `starframe hero` walks
 * five different games and counts which missing capability the most of them are
 * waiting on. A feature nobody's hero project asks for is a feature nobody needs;
 * a beat with no capability behind it is a promise the product has not kept. Both
 * are visible in one command, which is exactly what a slide deck cannot do.
 *
 * These are deliberately five DIFFERENT SHAPES of game, not five RPGs. An idle
 * clicker has no art pipeline and a platformer has no lore graph — a framework
 * tuned only on the game its author happens to be making is how you end up with
 * nine layers that only fit one project.
 */

export type State = 'works' | 'partial' | 'missing'

export type Capability = {
  id: string
  layer: Layer
  /** What it does, in the developer's terms rather than the framework's. */
  what: string
  state: State
  /** Only on `partial` — precisely what is and is not there yet. */
  caveat?: string
}

/**
 * Every capability the hero projects reference, and whether it is real today.
 *
 * ONE table, hand-maintained, and deliberately pessimistic: `partial` means the
 * moving parts exist somewhere but nothing enforces them, which from a
 * developer's seat is much closer to missing than to done. A studio module with
 * no gate behind it is a place to type things, not a layer that holds.
 */
export const CAPABILITIES: Capability[] = [
  // --- shipped -------------------------------------------------------------
  { id: 'engine.detect', layer: 'code', what: 'recognise the engine from its project marker', state: 'works' },
  { id: 'structure.import', layer: 'code', what: 'record where things already are, without moving any of them', state: 'works' },
  { id: 'agent.tunein', layer: 'agent', what: 'teach the repo\'s agent the conventions it must follow', state: 'works' },
  { id: 'baseline.ratchet', layer: 'code', what: 'grandfather today\'s mess so day one is green', state: 'works' },
  { id: 'gate.prepush', layer: 'code', what: 'block the push when a count goes up', state: 'works' },
  { id: 'canon.fields', layer: 'canon', what: 'every design doc declares its authority', state: 'works' },
  { id: 'canon.external', layer: 'canon', what: 'defer to the project\'s own doc checker when it has one', state: 'works' },
  { id: 'code.size', layer: 'code', what: 'no NEW source file over the budget', state: 'works' },
  { id: 'code.placement', layer: 'code', what: 'no NEW source file outside the mapped roots', state: 'works' },
  { id: 'debt.ladder', layer: 'code', what: 'price every unadopted layer, in that layer\'s own units', state: 'works' },

  // --- half there ----------------------------------------------------------
  {
    id: 'world.kinds', layer: 'world', state: 'partial',
    what: 'typed entity sheets — regions, factions, NPCs, items',
    caveat: 'the studio wiki has kinds and fields; nothing gates a repo that has none',
  },
  {
    id: 'world.links', layer: 'world', state: 'partial',
    what: 'a reference to another entity resolves, or it is a build error',
    caveat: 'broken links are counted on the project stats page; the gate never sees them',
  },
  {
    id: 'work.claim', layer: 'work', state: 'partial',
    what: 'one task, claimed by one worker, with a budget',
    caveat: 'the board enforces this over the API; the CLI and the gate know nothing about it',
  },
  {
    id: 'hats.scope', layer: 'work', state: 'partial',
    what: 'an agent is structurally unable to write outside its role',
    caveat: 'enforced in the write path of the studio API only; an agent with a shell bypasses it',
  },
  {
    id: 'assets.prompts', layer: 'assets', state: 'partial',
    what: 'every generated image traces back to the prompt and style that made it',
    caveat: 'the art studio records prompts; nothing stops an untracked PNG landing in the repo',
  },

  // --- not built -----------------------------------------------------------
  { id: 'canon.numeric', layer: 'canon', what: 'design decisions that are NUMBERS live in one table, not in prose', state: 'missing' },
  { id: 'canon.freeze', layer: 'canon', what: 'declare which docs are law at a version, and diff against it later', state: 'missing' },
  { id: 'style.reference', layer: 'style', what: 'a style bible with reference images that later work is checked against', state: 'missing' },
  { id: 'style.drift', layer: 'style', what: 'flag new work that has wandered off the established look', state: 'missing' },
  { id: 'style.voice', layer: 'style', what: 'the same check for written voice across tens of thousands of words', state: 'missing' },
  { id: 'world.graph', layer: 'world', what: 'quests and dialogue as a real graph — reachability, dead ends, orphans', state: 'missing' },
  { id: 'world.strings', layer: 'world', what: 'every player-facing string in one table, extractable and localisable', state: 'missing' },
  { id: 'systems.schema', layer: 'systems', what: 'game data is schema\'d and validated, so content is not code', state: 'missing' },
  { id: 'systems.unique', layer: 'systems', what: 'find duplicate and subsumed rows in a content table', state: 'missing' },
  { id: 'systems.sim', layer: 'systems', what: 'run the economy or the DPS curve before a human plays it', state: 'missing' },
  { id: 'systems.history', layer: 'systems', what: 'every balance change is a diff with a reason attached', state: 'missing' },
  { id: 'space.manifest', layer: 'space', what: 'levels and biomes are enumerated, not discovered by opening the editor', state: 'missing' },
  { id: 'space.curve', layer: 'space', what: 'difficulty across the level order, visible as one shape', state: 'missing' },
  { id: 'assets.provenance', layer: 'assets', what: 'no asset in the repo without a source — human, purchased, or generated', state: 'missing' },
  { id: 'engine.smoke', layer: 'code', what: 'prove the project still opens and boots before it can be pushed', state: 'missing' },
]

const BY_ID = new Map(CAPABILITIES.map((c) => [c.id, c]))
export const capability = (id: string): Capability | undefined => BY_ID.get(id)

export type Phase = 'CONCEIVE' | 'ESTABLISH' | 'BUILD' | 'SCALE' | 'SHIP'

export type Beat = {
  phase: Phase
  /** What the developer does, in their words. Never the framework's words. */
  you: string
  /** Capability ids this beat depends on. Empty means it needs nothing from us. */
  needs: string[]
  /** What goes wrong at this exact beat WITHOUT the framework. The whole argument. */
  without: string
}

export type Hero = {
  key: string
  title: string
  shape: string
  /** Why THIS game is in the set — the axis it stresses that the others do not. */
  stresses: string
  /** A real repo of this shape, when one exists. */
  realExample?: string
  beats: Beat[]
}

/** `works` if every capability is shipped, `missing` if any is absent. */
export function beatState(beat: Beat): State {
  if (beat.needs.length === 0) return 'works'
  const states = beat.needs.map((id) => capability(id)?.state ?? 'missing')
  if (states.includes('missing')) return 'missing'
  if (states.includes('partial')) return 'partial'
  return 'works'
}

export type Gap = {
  capability: Capability
  /** Which hero projects are blocked on it. Demand, counted rather than asserted. */
  heroes: string[]
}

/**
 * What is missing, ranked by how many different games are waiting on it.
 *
 * This is the only ordering that resists taste. A capability five shapes of game
 * all need is load-bearing; one that only the RPG needs is a feature for the RPG,
 * and knowing the difference before building either is the entire point of
 * writing the specs down as something executable.
 */
export function gaps(heroes: Hero[]): Gap[] {
  const demand = new Map<string, Set<string>>()
  for (const h of heroes) {
    for (const b of h.beats) {
      for (const id of b.needs) {
        const cap = capability(id)
        if (!cap || cap.state === 'works') continue
        const set = demand.get(id) ?? new Set<string>()
        set.add(h.key)
        demand.set(id, set)
      }
    }
  }
  return [...demand.entries()]
    .map(([id, set]) => ({ capability: capability(id)!, heroes: [...set].sort() }))
    .sort(
      (a, b) =>
        b.heroes.length - a.heroes.length ||
        // A wholly missing capability outranks a half-built one at equal demand:
        // finishing something is cheaper than starting it, but "nothing exists"
        // is the state that actually blocks a developer mid-beat.
        Number(b.capability.state === 'missing') - Number(a.capability.state === 'missing') ||
        a.capability.id.localeCompare(b.capability.id),
    )
}
