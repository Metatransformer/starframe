import { spawnSync } from 'node:child_process'

export type ShellResult =
  | { ok: true; stdout: string; stderr: string }
  | { ok: false; stdout: string; stderr: string; reason: string; remediation: string }

/**
 * Run a command in the target repo.
 *
 * FAIL SAFE, NOT FAIL QUIET. Borrowed wholesale from Valenfeld's
 * `tools/gates/run.py`, whose `changed_paths()` learned this the hard way: every
 * git call there used to have its failure swallowed, so a git that could not
 * answer produced an EMPTY touched set, which reads as "nothing changed" and
 * silently skips every scoped gate while still exiting 0.
 *
 * The same trap applies to us in a sharper form. Shelling out to a tool we do not
 * own means the tool can be missing — no python3, script deleted, wrong cwd — and
 * the tempting behaviour is to treat "could not run the check" as "the check
 * passed". That is a gate that reports green when it has verified nothing.
 *
 * So a failure to RUN is a failure, and it always carries the exact remediation.
 * A gate people cannot fix is a gate people learn to bypass.
 */
export function run(cmd: string[], cwd: string): ShellResult {
  const [bin, ...args] = cmd
  if (!bin) {
    return { ok: false, stdout: '', stderr: '', reason: 'empty command', remediation: 'Fix the `externalCheck` entry in starframe.json — it has no command.' }
  }

  let r
  try {
    r = spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  } catch (e) {
    return {
      ok: false, stdout: '', stderr: String(e),
      reason: `could not spawn \`${bin}\``,
      remediation: `Install \`${bin}\` or update \`rules.canon.externalCheck\` in starframe.json.`,
    }
  }

  if (r.error && (r.error as NodeJS.ErrnoException).code === 'ENOENT') {
    return {
      ok: false, stdout: '', stderr: '',
      reason: `\`${bin}\` is not on PATH`,
      remediation: bin === 'python3'
        ? 'Install Python 3, or point `rules.canon.externalCheck` at a different interpreter.'
        : `Install \`${bin}\`, or update \`rules.canon.externalCheck\` in starframe.json.`,
    }
  }

  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''

  if (r.status === null) {
    return { ok: false, stdout, stderr, reason: `\`${cmd.join(' ')}\` was killed by a signal`, remediation: 'Re-run; if it persists the check is crashing rather than failing.' }
  }
  if (r.status !== 0) {
    // A non-zero exit from the project's own checker is a REAL failure, not a
    // harness problem: the check ran and said no. Surface its output verbatim.
    return { ok: false, stdout, stderr, reason: `\`${cmd.join(' ')}\` exited ${r.status}`, remediation: '' }
  }
  return { ok: true, stdout, stderr }
}

/** Git helper. Returns null when git cannot answer, which callers must treat as unknown, never as empty. */
export function git(args: string[], cwd: string): string | null {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  if (r.status !== 0) return null
  return (r.stdout ?? '').trim()
}
