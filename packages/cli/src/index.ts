import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LAYERS, type Layer } from './config.js'
import { check } from './commands/check.js'
import { heroCmd } from './commands/hero.js'
import { init } from './commands/init.js'
import { status } from './commands/status.js'
import { git } from './shell.js'
import { BOLD, DIM, OFF, err, say } from './ui.js'

const USAGE = `${BOLD}starframe${OFF} — the anti-slop framework for game dev

  ${BOLD}starframe init${OFF} [path] [--dry-run] [--layers canon,code,agent]
      Import an existing game repo. Detects the engine, records the folder
      structure AS IT IS, tunes your agent in, baselines the existing mess and
      registers the gate. Never moves a file.

  ${BOLD}starframe check${OFF} [--tighten]
      The gate. Boolean: exit 0 or not. Fails only on violations ABOVE the
      committed baseline, so existing mess is grandfathered and new mess is not.
      --tighten records an improvement (ratchets down only).

  ${BOLD}starframe status${OFF}
      What is adopted, what it costs, and what leaving the rest ungoverned costs.

  ${BOLD}starframe hero${OFF} [name] [--verbose]
      Walk a complete game's development from the developer's seat, beat by
      beat, and see where Starframe helps and where it does not yet. With no
      name, ranks what is missing by how many of the five shapes need it.
      Touches nothing — there is no repo involved.

${DIM}Store of record is your game repo. Starframe writes config, never code your
game depends on. Deleting starframe.json, starframe-baseline.json and the
CLAUDE.md block removes it completely.${OFF}
`

/**
 * Resolve the repo to operate on.
 *
 * A positional path is honoured, which matters more than it looks: without it,
 * `starframe init ~/valenfeld` run from anywhere else silently initialises the
 * CURRENT repo instead — writing a CLAUDE.md block and a git hook into a project
 * nobody asked about. An argument this tool accepts and ignores is worse than one
 * it rejects.
 */
function repoRoot(rest: string[]): string | { error: string } {
  const positional = rest.find((a) => !a.startsWith('-'))
  const cwd = positional ? resolve(process.cwd(), positional) : process.cwd()
  if (positional && !existsSync(cwd)) return { error: `no such directory: ${positional}` }
  return git(['rev-parse', '--show-toplevel'], cwd) ?? cwd
}

export function main(argv: string[]): number {
  const [cmd, ...rest] = argv
  const has = (f: string) => rest.includes(f)
  // `--layers a,b` takes a value that is not a path; drop it before scanning for one.
  const li = rest.indexOf('--layers')
  const positionals = li === -1 ? rest : rest.filter((_, i) => i !== li && i !== li + 1)

  // `hero` is resolved BEFORE the repo is, because it is the one command whose
  // positional is a hero name rather than a path — `repoRoot` would otherwise
  // reject `starframe hero skyhold` with "no such directory: skyhold".
  if (cmd === 'hero') {
    return heroCmd(
      positionals.find((a) => !a.startsWith('-')),
      { verbose: has('--verbose') },
    )
  }

  const resolved = repoRoot(positionals)
  if (typeof resolved !== 'string') {
    err(resolved.error)
    return 2
  }
  const root = resolved

  switch (cmd) {
    case 'init': {
      const i = rest.indexOf('--layers')
      let layers: Layer[] | null = null
      if (i !== -1) {
        const raw = rest[i + 1]
        if (!raw) {
          err('--layers needs a comma-separated list')
          return 2
        }
        const parts = raw.split(',').map((s) => s.trim())
        const bad = parts.filter((p) => !(LAYERS as readonly string[]).includes(p))
        if (bad.length > 0) {
          err(`unknown layer(s): ${bad.join(', ')}\nvalid: ${LAYERS.join(', ')}`)
          return 2
        }
        layers = parts as Layer[]
      }
      return init(root, { dryRun: has('--dry-run'), layers })
    }
    case 'check':
      return check(root, { tighten: has('--tighten') })
    case 'status':
      return status(root)
    case '--help':
    case '-h':
    case 'help':
    case undefined:
      say(USAGE)
      return 0
    default:
      err(`unknown command: ${cmd}\n`)
      say(USAGE)
      return 2
  }
}

/**
 * Run the CLI only when this file IS the entrypoint.
 *
 * This used to be `process.argv[1].includes('starframe')`, which is a substring
 * test against a path — so any process whose script path merely contains the word
 * would run `main()` and then `process.exit`. The studio's API imports this
 * package, and this repo's own worktree is called `starframe-...`, so the API
 * server would have exited on boot with the CLI usage text.
 */
const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : ''
if (entry === import.meta.url) {
  try {
    process.exit(main(process.argv.slice(2)))
  } catch (e) {
    err(`starframe: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(2)
  }
}
