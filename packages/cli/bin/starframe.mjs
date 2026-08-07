#!/usr/bin/env node
// Thin launcher so `starframe` works from any repo. The CLI is TypeScript run
// through tsx: it has no build step and no DB dependency, because the store of
// record is your game repo, not a database.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = join(here, '..')
const repo = join(pkg, '..', '..')

const r = spawnSync(
  process.execPath,
  [join(repo, 'node_modules', 'tsx', 'dist', 'cli.mjs'), '--tsconfig', join(repo, 'tsconfig.json'), join(pkg, 'src', 'index.ts'), ...process.argv.slice(2)],
  // The generated git hook needs an absolute way to call us back when `starframe`
  // is not on the PATH git hands a hook. The child sees `src/index.ts` as argv[1],
  // which is not runnable by bare node, so pass this launcher's path down.
  { stdio: 'inherit', env: { ...process.env, STARFRAME_BIN: fileURLToPath(import.meta.url) } },
)
process.exit(r.status ?? 2)
