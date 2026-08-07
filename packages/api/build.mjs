import { build } from 'esbuild'

/**
 * Bundles the server into a single ESM file for Electron and for cloud deploys.
 *
 * The banner is not optional. TypeORM pulls in CommonJS dependencies that
 * reference `require`, `__dirname` and `__filename` at module scope; none of
 * those exist in an ES module, so without these shims the bundle throws on
 * import rather than at a call site, which makes it look like a TypeORM bug
 * rather than a packaging one.
 */
await build({
  entryPoints: ['src/server.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/server.mjs',
  // Native bindings and the pg driver stay external — they cannot be bundled and
  // must resolve from node_modules at runtime.
  external: ['better-sqlite3', 'pg', 'pg-native', 'pg-query-stream'],
  banner: {
    js: [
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
