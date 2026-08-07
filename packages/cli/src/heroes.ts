import type { Hero } from './hero.js'

/**
 * The five hero projects.
 *
 * Each one is written from the developer's seat: the beats are what a person
 * actually does, in the order they actually do it, from an empty directory to a
 * push. They are not user stories and they are not features — a beat exists
 * whether or not Starframe can help with it, which is what makes the gaps real.
 *
 * `without:` on every beat is the anti-slop argument stated at the smallest
 * possible scale. Not "AI produces inconsistent output" — but "the loot table is
 * in three .gd files and the balance pass touches two of them".
 */

/**
 * The Elder Scrolls shape. One continuous world, a main quest that has to still
 * make sense after two hundred hours of side content, and thousands of files.
 *
 * Stresses VOLUME. Every other hero could be held together by one person
 * remembering things; this one cannot, and that is the whole test.
 */
const SKYHOLD: Hero = {
  key: 'skyhold',
  title: 'open-world RPG',
  shape: '12 regions · ~200 quests · ~4,000 files · 2+ years',
  stresses: 'volume — the point where no single person can hold the project in their head',
  realExample: 'valenfeld',
  beats: [
    {
      phase: 'CONCEIVE',
      you: 'write the pitch — one paragraph, the fantasy you are selling',
      needs: ['canon.fields'],
      without: 'in six months there are three pitch documents and no way to say which one is current',
    },
    {
      phase: 'CONCEIVE',
      you: 'name the three pillars every feature has to serve',
      needs: ['canon.fields', 'canon.freeze'],
      without: 'every new system claims to be core, and nothing is ever cut',
    },
    {
      phase: 'ESTABLISH',
      you: 'point Starframe at the repo and let it learn the layout',
      needs: ['engine.detect', 'structure.import'],
      without: 'a convention imposed from outside moves a .gd and silently breaks every scene that referenced it',
    },
    {
      phase: 'ESTABLISH',
      you: 'tune the agent in so it knows the rules before it writes anything',
      needs: ['agent.tunein'],
      without: 'the agent invents a fourth folder convention on its first task, politely and confidently',
    },
    {
      phase: 'ESTABLISH',
      you: 'baseline what is already wrong so today can be green',
      needs: ['baseline.ratchet'],
      without: 'a rule that indicts 2,003 existing files is red on day one and switched off by lunch',
    },
    {
      phase: 'ESTABLISH',
      you: 'register the gate, so none of the above is optional any more',
      needs: ['gate.prepush'],
      without: 'the conventions live in a document that everyone agrees with and nobody runs',
    },
    {
      phase: 'ESTABLISH',
      you: 'write the style bible — what this world actually looks like',
      needs: ['style.reference'],
      without: 'region 7 is a different game visually and nobody noticed until the trailer',
    },
    {
      phase: 'BUILD',
      you: 'name the 12 regions and write a page on each',
      needs: ['world.kinds'],
      without: 'regions live in prose across nine documents, two of which contradict the map',
    },
    {
      phase: 'BUILD',
      you: 'write the factions and the NPCs, linked to the regions they belong to',
      needs: ['world.kinds', 'world.links'],
      without: 'an NPC references a village that got renamed, and you find out when a player does',
    },
    {
      phase: 'BUILD',
      you: 'lay the main quest out as a graph and check every branch is reachable',
      needs: ['world.graph'],
      without: 'act 3 has a branch nobody can reach because its trigger was cut in act 2',
    },
    {
      phase: 'BUILD',
      you: 'get the item, stat and loot tables out of code and into data',
      needs: ['systems.schema'],
      without: 'balancing a sword means editing three .gd files and hoping you found all of them',
    },
    {
      phase: 'BUILD',
      you: 'build the vertical slice — one region, one quest, one dungeon, playable',
      needs: ['code.size', 'code.placement'],
      without: 'the slice becomes the codebase, and its shortcuts become the architecture',
    },
    {
      phase: 'BUILD',
      you: 'commission the concept art for that region against the style bible',
      needs: ['assets.prompts', 'assets.provenance', 'style.reference'],
      without: 'nobody can say which prompt made the hero image, so nobody can make another one like it',
    },
    {
      phase: 'SCALE',
      you: 'build regions 2 through 12 without the tone drifting',
      needs: ['style.drift', 'world.kinds'],
      without: 'the drift is invisible per-region and obvious across all twelve, by which point it is the game',
    },
    {
      phase: 'SCALE',
      you: 'hand three regions to three agents at once and let them work',
      needs: ['work.claim', 'hats.scope'],
      without: 'two agents refactor the same dialogue system in opposite directions on the same afternoon',
    },
    {
      phase: 'SCALE',
      you: 'keep 4,000 files from becoming 4,000 conventions',
      needs: ['code.size', 'code.placement'],
      without: 'the codebase is legible in year one and archaeology in year two',
    },
    {
      phase: 'SCALE',
      you: 'pull every player-facing string into one table for localisation',
      needs: ['world.strings'],
      without: 'the translator gets a spreadsheet assembled by grep, missing the strings built at runtime',
    },
    {
      phase: 'SHIP',
      you: 'freeze canon — declare which documents are law at 1.0',
      needs: ['canon.freeze'],
      without: 'the DLC team inherits 200 documents and no idea which ones were ever true',
    },
    {
      phase: 'SHIP',
      you: 'prove the project still opens and boots',
      needs: ['engine.smoke'],
      without: 'green checks on a build that has not opened in the editor since Tuesday',
    },
    {
      phase: 'SHIP',
      you: 'push — the gate is the last thing between you and main',
      needs: ['gate.prepush'],
      without: 'the last thing between you and main is whether you remembered',
    },
  ],
}

/**
 * The horde survivor. Ten minutes a run, 200 enemies on screen, and the entire
 * game living in tuning numbers.
 *
 * Stresses DATA DENSITY. Almost no code and almost no art — if L3 SYSTEMS is not
 * real, Starframe governs the 10% of this project that was never the problem.
 */
const SWARM: Hero = {
  key: 'swarm',
  title: 'horde survivor',
  shape: '~3,000 lines of code · ~60 upgrades · ~40 enemies · 3 months',
  stresses: 'data density — the game IS the numbers, and the code is a rounding error',
  realExample: 'roguelite-rpg',
  beats: [
    {
      phase: 'CONCEIVE',
      you: 'write the pitch and the one number that makes it fun',
      needs: ['canon.fields', 'canon.numeric'],
      without: 'the target DPS curve lives in a Discord message from March',
    },
    {
      phase: 'ESTABLISH',
      you: 'init, tune the agent in, baseline, register the gate',
      needs: ['engine.detect', 'structure.import', 'agent.tunein', 'baseline.ratchet', 'gate.prepush'],
      without: 'four separate setup steps, three of which get skipped on a three-month project',
    },
    {
      phase: 'BUILD',
      you: 'define the enemy table — stats, behaviour, spawn weight — as data',
      needs: ['systems.schema'],
      without: 'enemy 34 is a copy-pasted .gd with two numbers changed and one bug inherited',
    },
    {
      phase: 'BUILD',
      you: 'define the weapon and upgrade tables the same way',
      needs: ['systems.schema'],
      without: 'adding an upgrade means touching the upgrade menu, the pool, and the save format',
    },
    {
      phase: 'BUILD',
      you: 'write the wave schedule as data, not as a switch statement',
      needs: ['systems.schema'],
      without: 'the difficulty curve is a 400-line function nobody wants to be the one to edit',
    },
    {
      phase: 'BUILD',
      you: 'build the run loop — spawn, fight, level up, die, repeat',
      needs: ['code.size', 'code.placement'],
      without: 'the run loop becomes the god object every system reaches into',
    },
    {
      phase: 'BUILD',
      you: 'one art pass — 40 enemies that read at 200 on screen',
      needs: ['style.reference', 'assets.prompts'],
      without: 'silhouettes that are individually fine and indistinguishable in a crowd',
    },
    {
      phase: 'SCALE',
      you: 'ask an agent for 40 more upgrades, inside the schema',
      needs: ['systems.schema', 'hats.scope'],
      without: '40 upgrades in a shape the game cannot load, discovered one at a time',
    },
    {
      phase: 'SCALE',
      you: 'find the two upgrades that turned out to do the same thing',
      needs: ['systems.unique'],
      without: 'players find them first and call the build boring',
    },
    {
      phase: 'SCALE',
      you: 'simulate the DPS curve before anyone plays it',
      needs: ['systems.sim'],
      without: 'balance is twenty manual runs per pass, so the pass happens twice instead of twenty times',
    },
    {
      phase: 'SCALE',
      you: 'keep every balance change attached to a reason',
      needs: ['systems.history'],
      without: 'a number was 12, then 8, then 12 again — and nobody remembers why it moved either time',
    },
    {
      phase: 'SHIP',
      you: 'freeze the numbers and prove the build boots',
      needs: ['canon.freeze', 'engine.smoke'],
      without: 'shipping a tuning file that was mid-experiment on Friday afternoon',
    },
    {
      phase: 'SHIP',
      you: 'push',
      needs: ['gate.prepush'],
      without: 'the last thing between you and main is whether you remembered',
    },
  ],
}

/**
 * The precision platformer. Tiny codebase, enormous level count, and a feel spec
 * measured in frames.
 *
 * Stresses AUTHORED SPACE. L4 is a layer the RPG barely touches and this game is
 * made of — 80 hand-built levels in an order that has to teach.
 */
const ASCENT: Hero = {
  key: 'ascent',
  title: 'precision platformer',
  shape: '~2,000 lines of code · 80 levels · 6 mechanics · 6 months',
  stresses: 'authored space — the levels ARE the design document',
  beats: [
    {
      phase: 'CONCEIVE',
      you: 'write the feel spec — jump height in tiles, coyote frames, buffer frames',
      needs: ['canon.numeric'],
      without: 'the feel is tuned by hand every time someone touches the controller code, and drifts every time',
    },
    {
      phase: 'CONCEIVE',
      you: 'name the six mechanics and the order the player learns them',
      needs: ['canon.fields', 'space.manifest'],
      without: 'mechanic 5 gets introduced in three different levels, all of which think they are first',
    },
    {
      phase: 'ESTABLISH',
      you: 'init, tune in, baseline, gate',
      needs: ['engine.detect', 'structure.import', 'agent.tunein', 'baseline.ratchet', 'gate.prepush'],
      without: 'a six-month project with no rules for six months',
    },
    {
      phase: 'BUILD',
      you: 'build the controller until the feel spec is met exactly',
      needs: ['canon.numeric', 'code.size'],
      without: 'the spec says 4 coyote frames and the code says 6, and the code wins silently',
    },
    {
      phase: 'BUILD',
      you: 'enumerate the levels — id, mechanic taught, intended difficulty',
      needs: ['space.manifest'],
      without: 'the level list is whatever files happen to be in the scenes folder',
    },
    {
      phase: 'BUILD',
      you: 'author the first 10 levels and check each one teaches its mechanic',
      needs: ['space.manifest', 'space.curve'],
      without: 'level 4 needs a mechanic level 9 introduces, and only playtesters find out',
    },
    {
      phase: 'SCALE',
      you: 'build 80 levels and keep the difficulty curve a curve',
      needs: ['space.curve'],
      without: 'a spike at 31 and a plateau from 44 to 58, invisible until the reviews',
    },
    {
      phase: 'SCALE',
      you: 'change a mechanic and find every level that assumed the old one',
      needs: ['space.manifest', 'world.links'],
      without: 'opening 80 scenes by hand, or shipping four that are now impossible',
    },
    {
      phase: 'SHIP',
      you: 'prove all 80 levels still load and are completable',
      needs: ['engine.smoke', 'space.manifest'],
      without: 'level 62 has been broken since a refactor in month four',
    },
    {
      phase: 'SHIP',
      you: 'push',
      needs: ['gate.prepush'],
      without: 'the last thing between you and main is whether you remembered',
    },
  ],
}

/**
 * The idle clicker. No art pipeline, no levels, no lore — a spreadsheet that
 * became a game.
 *
 * Stresses À LA CARTE. This project should legitimately adopt L0, L3, L7 and L8
 * and never adopt L1, L2, L4 or L5 — and Starframe must be able to say that
 * without calling it 44% adopted.
 */
const MINT: Hero = {
  key: 'mint',
  title: 'idle / incremental',
  shape: '~1,500 lines of code · ~120 formulas · almost no assets · 6 weeks',
  stresses: 'à la carte — a real game that will correctly never adopt four of the nine layers',
  beats: [
    {
      phase: 'CONCEIVE',
      you: 'write the pitch, and the growth curve that is the actual design',
      needs: ['canon.fields', 'canon.numeric'],
      without: 'the curve lives in a spreadsheet on someone\'s desktop and the game slowly disagrees with it',
    },
    {
      phase: 'ESTABLISH',
      you: 'adopt L0, L3, L7 and L8 — and decline the other five on purpose',
      needs: ['debt.ladder'],
      without: 'a framework that treats declining the art layer as debt on a game with no art',
    },
    {
      phase: 'ESTABLISH',
      you: 'init, tune in, baseline, gate',
      needs: ['engine.detect', 'structure.import', 'agent.tunein', 'baseline.ratchet', 'gate.prepush'],
      without: 'six weeks is exactly short enough to skip setup and exactly long enough to regret it',
    },
    {
      phase: 'BUILD',
      you: 'put every cost, rate and multiplier in one formula table',
      needs: ['systems.schema', 'canon.numeric'],
      without: 'the prestige multiplier is defined in two places that agree until they do not',
    },
    {
      phase: 'BUILD',
      you: 'build the tick loop and the save format',
      needs: ['code.size', 'code.placement'],
      without: 'the save format grows a field per feature and can never be read by an older build',
    },
    {
      phase: 'SCALE',
      you: 'simulate 100 hours of play before a human plays ten minutes',
      needs: ['systems.sim'],
      without: 'the wall at hour 30 is discovered by a player at hour 30',
    },
    {
      phase: 'SCALE',
      you: 'add 80 more upgrades without breaking the curve',
      needs: ['systems.schema', 'systems.sim', 'systems.unique'],
      without: 'upgrade 61 trivialises the mid game and nothing catches it',
    },
    {
      phase: 'SCALE',
      you: 'keep every tuning change attached to the reason it was made',
      needs: ['systems.history'],
      without: 'a balance pass that reverts a fix from two weeks ago, twice',
    },
    {
      phase: 'SHIP',
      you: 'freeze the curve, prove it boots, push',
      needs: ['canon.freeze', 'engine.smoke', 'gate.prepush'],
      without: 'shipping the experiment instead of the design',
    },
  ],
}

/**
 * The narrative adventure. Forty thousand words, a branching graph, and one
 * voice that has to survive all of it.
 *
 * Stresses WRITTEN CONSISTENCY at a scale where an agent is genuinely useful and
 * genuinely dangerous — the exact case the framework exists for.
 */
const SIGNAL: Hero = {
  key: 'signal',
  title: 'narrative adventure',
  shape: '~40,000 words · ~300 dialogue nodes · 5 endings · 8 months',
  stresses: 'written consistency — where an agent is most useful and most dangerous',
  beats: [
    {
      phase: 'CONCEIVE',
      you: 'write the premise and the tone bible — how this game sounds',
      needs: ['canon.fields', 'style.voice'],
      without: 'the tone is in the first 5,000 words and nowhere else, so only the author can hold it',
    },
    {
      phase: 'CONCEIVE',
      you: 'name the five endings and what earns each one',
      needs: ['canon.fields', 'world.graph'],
      without: 'ending 4 is reachable by accident and ending 2 is not reachable at all',
    },
    {
      phase: 'ESTABLISH',
      you: 'init, tune in, baseline, gate',
      needs: ['engine.detect', 'structure.import', 'agent.tunein', 'baseline.ratchet', 'gate.prepush'],
      without: 'an eight-month writing project governed entirely by memory',
    },
    {
      phase: 'BUILD',
      you: 'write the character sheets — want, wound, and how they speak',
      needs: ['world.kinds'],
      without: 'a character who is wry in act 1 and earnest in act 3 for no written reason',
    },
    {
      phase: 'BUILD',
      you: 'build the dialogue as a graph, not as a pile of files',
      needs: ['world.graph'],
      without: 'nobody can answer "can the player reach this line" without playing to it',
    },
    {
      phase: 'BUILD',
      you: 'write act 1 and check every branch lands somewhere',
      needs: ['world.graph'],
      without: 'four dead ends that read as bugs and were merely unfinished',
    },
    {
      phase: 'SCALE',
      you: 'let an agent draft the ambient barks, in the established voice',
      needs: ['style.voice', 'hats.scope'],
      without: 'six hundred lines of competent, tonally wrong dialogue that all needs rewriting',
    },
    {
      phase: 'SCALE',
      you: 'rename a character in month six and find all 300 references',
      needs: ['world.links'],
      without: 'a find-and-replace that also renames the unrelated town',
    },
    {
      phase: 'SCALE',
      you: 'pull all 40,000 words into one table for editing and localisation',
      needs: ['world.strings'],
      without: 'the copy editor works from a build, and their fixes land as a list of screenshots',
    },
    {
      phase: 'SHIP',
      you: 'prove every ending is reachable and no node is orphaned',
      needs: ['world.graph'],
      without: 'shipping five endings and knowing three of them work',
    },
    {
      phase: 'SHIP',
      you: 'freeze canon, prove it boots, push',
      needs: ['canon.freeze', 'engine.smoke', 'gate.prepush'],
      without: 'the last thing between you and main is whether you remembered',
    },
  ],
}

export const HEROES: Hero[] = [SKYHOLD, SWARM, ASCENT, MINT, SIGNAL]

export const hero = (key: string): Hero | undefined =>
  HEROES.find((h) => h.key === key.toLowerCase())
