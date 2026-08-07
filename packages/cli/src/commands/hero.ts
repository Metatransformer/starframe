import { LAYER_LABEL } from '../config.js'
import { beatState, capability, gaps, type Hero, type State } from '../hero.js'
import { HEROES, hero as findHero } from '../heroes.js'
import { BOLD, DIM, GREEN, OFF, RED, YELLOW, err, say } from '../ui.js'

/**
 * `starframe hero` — the roadmap, derived instead of asserted.
 *
 * This command never touches your repo. It walks a complete game's development
 * from the developer's seat and marks, beat by beat, whether Starframe can
 * actually help there yet. Beats it cannot help with are printed in full rather
 * than omitted, because a spec that only lists what is finished is a changelog.
 *
 * With no argument it walks nothing and instead counts demand: which missing
 * capability the most different SHAPES of game are waiting on. That number is
 * the only thing in this project allowed to decide what gets built next.
 */
export function heroCmd(name: string | undefined, opts: { verbose: boolean }): number {
  if (!name) return overview()

  const h = findHero(name)
  if (!h) {
    err(`${RED}unknown hero project: ${name}${OFF}`)
    err(`available: ${HEROES.map((x) => x.key).join(', ')}`)
    return 2
  }
  return walk(h, opts.verbose)
}

const MARK: Record<State, string> = {
  works: `${GREEN}✓${OFF}`,
  partial: `${YELLOW}~${OFF}`,
  missing: `${RED}✗${OFF}`,
}

function walk(h: Hero, verbose: boolean): number {
  say(`${BOLD}${h.key.toUpperCase()}${OFF} ${DIM}— ${h.title}${OFF}`)
  say(`  ${DIM}${h.shape}${OFF}`)
  say(`  ${DIM}stresses: ${h.stresses}${OFF}`)
  if (h.realExample) say(`  ${DIM}real example: ${h.realExample}${OFF}`)
  say()

  let phase = ''
  let n = 0
  for (const b of h.beats) {
    if (b.phase !== phase) {
      if (phase) say()
      phase = b.phase
      say(`  ${BOLD}${phase}${OFF}`)
    }
    n += 1
    const state = beatState(b)
    say(`  ${MARK[state]} ${String(n).padStart(2)}  ${b.you}`)

    // One line per capability, each carrying its OWN mark. A beat that needs
    // five things and has four used to print as a single ✗ over one run-on line,
    // which told you it was blocked but never which part was the blocker.
    if (b.needs.length === 0) {
      say(`        ${DIM}needs nothing from starframe${OFF}`)
    }
    for (const id of b.needs) {
      const c = capability(id)
      if (!c) continue
      say(`        ${MARK[c.state]} ${DIM}${LAYER_LABEL[c.layer].padEnd(10)} ${c.id.padEnd(19)} ${c.what}${OFF}`)
      // The caveat is the difference between "there is a screen for that" and
      // "the gate enforces it" — the difference the whole framework turns on.
      if (c.caveat) say(`          ${YELLOW}·${OFF} ${DIM}${c.caveat}${OFF}`)
    }
    if (verbose || state !== 'works') {
      say(`        ${DIM}without this: ${b.without}${OFF}`)
    }
  }

  const states = h.beats.map(beatState)
  const count = (s: State) => states.filter((x) => x === s).length
  say()
  say(`  ${GREEN}${count('works')}${OFF} of ${h.beats.length} beats are supported today`)
  if (count('partial') > 0) say(`  ${YELLOW}${count('partial')}${OFF} half there — the parts exist, nothing enforces them`)
  if (count('missing') > 0) say(`  ${RED}${count('missing')}${OFF} not built yet`)
  say()
  say(`  ${DIM}nothing was written. this is a walk-through, not a scaffold.${OFF}`)
  if (!verbose) say(`  ${DIM}--verbose also shows what goes wrong at the beats that already work${OFF}`)
  return 0
}

/**
 * The demand table.
 *
 * Sorted by how many DIFFERENT shapes of game are blocked, never by how
 * interesting the capability is to build. A thing four of five heroes need is
 * infrastructure; a thing one needs is that project's feature request wearing a
 * framework's clothes.
 */
function overview(): number {
  say(`${BOLD}HERO PROJECTS${OFF} ${DIM}— five shapes of game, walked from the developer's seat${OFF}`)
  say()
  for (const h of HEROES) {
    const states = h.beats.map(beatState)
    const ok = states.filter((s) => s === 'works').length
    say(`  ${BOLD}${h.key.padEnd(9)}${OFF} ${h.title}`)
    say(`  ${' '.repeat(9)} ${DIM}${h.shape}${OFF}`)
    say(`  ${' '.repeat(9)} ${DIM}stresses ${h.stresses}${OFF}`)
    say(`  ${' '.repeat(9)} ${ok === states.length ? GREEN : DIM}${ok}/${states.length} beats supported today${OFF}`)
    say()
  }

  const g = gaps(HEROES)
  if (g.length === 0) {
    say(`${GREEN}every beat in every hero project is supported.${OFF}`)
    return 0
  }

  say(`${BOLD}WHAT IS MISSING${OFF} ${DIM}— ranked by how many of the five are waiting on it${OFF}`)
  say()
  for (const { capability: c, heroes } of g) {
    const bar = `${heroes.length}/${HEROES.length}`
    const colour = heroes.length >= 3 ? RED : heroes.length === 2 ? YELLOW : DIM
    say(`  ${colour}${bar}${OFF}  ${BOLD}${c.id.padEnd(20)}${OFF} ${DIM}${LAYER_LABEL[c.layer]}${OFF}`)
    say(`        ${c.what}`)
    say(`        ${DIM}${c.state === 'partial' ? `half there — ${c.caveat}` : 'not built'}${OFF}`)
    say(`        ${DIM}blocks: ${heroes.join(', ')}${OFF}`)
    say()
  }
  say(`${DIM}walk one in full: \`starframe hero ${HEROES[0]?.key ?? 'skyhold'}\`${OFF}`)
  return 0
}
