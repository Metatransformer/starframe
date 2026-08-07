import { build } from 'esbuild'

/**
 * Bundles the MCP server into one file with a shebang, so an MCP client can
 * launch it with plain `node` and no workspace resolution, no tsx, no pnpm.
 * That matters because the launcher is often Claude Desktop or a bare `claude`
 * session with a cwd somewhere else entirely.
 *
 * The banner shims are the same ones the API bundle needs: TypeORM reaches for
 * `require`, `__dirname` and `__filename` at module scope, none of which exist
 * in an ES module.
 */
await build({
  entryPoints: ['src/bin.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/server.mjs',
  external: ['better-sqlite3', 'pg', 'pg-native', 'pg-query-stream'],
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __createRequire } from 'node:module'",
      "import { fileURLToPath as __fileURLToPath } from 'node:url'",
      "import { dirname as __pathDirname } from 'node:path'",
      'const require = __createRequire(import.meta.url)',
      'const __filename = __fileURLToPath(import.meta.url)',
      'const __dirname = __pathDirname(__filename)',
    ].join('\n'),
  },
  logLevel: 'info',
})
