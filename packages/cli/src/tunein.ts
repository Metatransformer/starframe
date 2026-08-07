import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Config } from './config.js'
import { LAYER_LABEL } from './config.js'
import { ADAPTERS } from './engines.js'

const BEGIN = '<!-- starframe:begin -->'
const END = '<!-- starframe:end -->'

/**
 * Write the agent instruction layer (L8).
 *
 * This is the step that makes every later step possible, and it is why L8 is in
 * slice one rather than being a layer for later. Starframe has no runtime in your
 * game and no daemon watching your files — its executor is the agent already
 * sitting in the repo. Tuning that agent in is how the framework is delivered at
 * all. After this runs, "migrate scripts/systems to Starframe" is a sentence the
 * agent can act on, because the instructions for what that means are now local.
 *
 * The block is fenced by markers so re-running `init` updates it in place instead
 * of appending a second copy, and deleting the fence removes Starframe's claim on
 * the file entirely.
 */
export function tuneIn(root: string, cfg: Config, opts: { dryRun: boolean }): { file: string; action: 'created' | 'updated' | 'unchanged' } {
  const file = cfg.rules.agent?.file ?? 'CLAUDE.md'
  const p = join(root, file)
  const block = renderBlock(cfg)

  let next: string
  let action: 'created' | 'updated' | 'unchanged'

  if (!existsSync(p)) {
    next = `# ${cfg.project}\n\n${block}\n`
    action = 'created'
  } else {
    const current = readFileSync(p, 'utf8')
    const start = current.indexOf(BEGIN)
    const stop = current.indexOf(END)
    if (start !== -1 && stop !== -1 && stop > start) {
      const replaced = current.slice(0, start) + block + current.slice(stop + END.length)
      if (replaced === current) return { file, action: 'unchanged' }
      next = replaced
      action = 'updated'
    } else {
      next = current.replace(/\n*$/, '\n') + '\n' + block + '\n'
      action = 'updated'
    }
  }

  if (!opts.dryRun) {
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, next)
  }
  return { file, action }
}

function renderBlock(cfg: Config): string {
  const a = ADAPTERS[cfg.engine]
  const adopted = cfg.adopted.map((l) => LAYER_LABEL[l])
  const code = cfg.rules.code

  const lines: string[] = [
    BEGIN,
    '## Starframe',
    '',
    `This project is governed by Starframe. Engine: **${a.label}**. Run \`starframe status\` to see`,
    'what is adopted and what it currently costs to leave the rest ungoverned.',
    '',
    `**Adopted layers:** ${adopted.length > 0 ? adopted.join(' · ') : 'none yet'}`,
    '',
    '### Rules you must follow',
    '',
    '1. **Never move or rename an existing source file to satisfy a convention.**',
    `   On ${a.label}, ${a.relocationHazard}. Starframe records where things ARE and governs`,
    '   where NEW things go. If something is in the wrong place, leave it there.',
    '2. **Existing violations are grandfathered and are not yours to fix.**',
    '   `starframe-baseline.json` holds the agreed counts. The gate fails only on a number going',
    '   UP. Do not go on a cleanup spree — fix what you are asked to fix.',
    '3. **Never edit `starframe-baseline.json` to make a check pass.** Raising a count needs a',
    '   human and a reason. Silencing the gate is worse than the violation.',
    '4. **Never push with `--no-verify`.** A failing gate tells you to split the change or take',
    '   that flag — that offer is made to the human reading the terminal, not to you. If you',
    '   believe a violation is deliberate, stop and say so; do not decide it on their behalf.',
    '5. **`starframe check` before you push.** It is what the gate runs, so a green local run',
    '   means a green push.',
  ]

  // Numbered by a counter, not by hand. The conditional rules used to carry
  // literal numbers plus a `code ? '6' : '5'` ternary, so inserting one rule above
  // silently produced a list that went 4, 5, 5.
  let n = lines.filter((l) => /^\d+\. /.test(l)).length

  if (cfg.adopted.includes('code') && code) {
    lines.push(
      `${++n}. **New ${code.ext} files: at or under ${code.maxLines} lines, under ${code.roots.join(' or ') || 'the project roots'}.**`,
      `   If a new file would exceed the budget, split it along a real seam — do not raise the budget.`,
    )
  }
  if (cfg.adopted.includes('canon') && cfg.rules.canon?.externalCheck) {
    lines.push(
      `${++n}. **Docs are checked by this project's own tool:** \`${cfg.rules.canon.externalCheck.join(' ')}\`.`,
      '   Read what it says before adding a design doc — it usually wants you to EDIT an existing',
      '   doc rather than write a new one.',
    )
  }

  lines.push(
    '',
    '### Where things live',
    '',
    '```',
    ...(['code', 'docs', 'world', 'assets'] as const).map(
      (k) => `  ${k.padEnd(7)} ${cfg.structure[k].length > 0 ? cfg.structure[k].join(', ') : '(not mapped)'}`,
    ),
    '```',
    '',
    'This map is imported from the repo as it is, not imposed on it. It is the answer to',
    '"where does a new file go", never a claim that existing files are in the wrong place.',
    END,
  )
  return lines.join('\n')
}
