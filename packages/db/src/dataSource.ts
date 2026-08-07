import 'reflect-metadata'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DataSource } from 'typeorm'
import { Activity } from './entities/Activity.js'
import { Asset } from './entities/Asset.js'
import { BoardColumn } from './entities/BoardColumn.js'
import { Card } from './entities/Card.js'
import { GameObject } from './entities/GameObject.js'
import { Link } from './entities/Link.js'
import { ObjectType } from './entities/ObjectType.js'
import { Project } from './entities/Project.js'
import { Prompt } from './entities/Prompt.js'
import { Relation } from './entities/Relation.js'
import { Role } from './entities/Role.js'

export const entities = [
  Project,
  ObjectType,
  Relation,
  GameObject,
  Link,
  Role,
  BoardColumn,
  Card,
  Prompt,
  Asset,
  Activity,
]

/**
 * THE abstraction between local and cloud.
 *
 * One entity set, two drivers. Everything above this file is written against
 * repositories and knows nothing about which database it is talking to — which
 * is what lets the identical server run inside Electron on a laptop and behind
 * a domain against a managed Postgres.
 */
export type StoreConfig =
  | { driver: 'sqlite'; file: string }
  | { driver: 'postgres'; url: string }

export function storeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): StoreConfig {
  const url = env.DATABASE_URL
  if (url && /^postgres(ql)?:\/\//.test(url)) return { driver: 'postgres', url }

  // Anchored to the home directory, never to cwd. A relative default means the
  // database you get depends on which directory you happened to run the command
  // from — so `pnpm -C packages/api start` and `node dist/server.mjs` silently
  // open two different databases and the app looks like it lost your data.
  // Electron overrides this with its userData path; deploys override with
  // DATABASE_URL.
  const file = env.STARFRAME_DB
    ? resolve(env.STARFRAME_DB)
    : join(homedir(), '.starframe', 'starframe.db')
  return { driver: 'sqlite', file }
}

/** Where uploaded and generated art lives. Sibling of the database, same logic. */
export function assetRootFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  return env.STARFRAME_ASSETS
    ? resolve(env.STARFRAME_ASSETS)
    : join(homedir(), '.starframe', 'assets')
}

export function createDataSource(config: StoreConfig): DataSource {
  const shared = {
    entities,
    // v0.1 has no released schema and therefore no users to migrate. The moment
    // a version ships, synchronize goes off and migrations take over — a
    // synchronize against someone else's project is how you destroy their work.
    synchronize: true,
    logging: process.env.STARFRAME_SQL_LOG === '1',
  } as const

  if (config.driver === 'postgres') {
    return new DataSource({ type: 'postgres', url: config.url, ...shared })
  }

  return new DataSource({
    type: 'better-sqlite3',
    database: config.file,
    ...shared,
    // Three processes share this file — the studio's server, the CLI, and an
    // MCP server spawned per agent. The default rollback journal takes an
    // EXCLUSIVE lock for the whole of every write, so a studio save landing
    // while an agent writes fails outright with SQLITE_BUSY. WAL lets readers
    // run through a writer; busy_timeout makes two writers queue for five
    // seconds instead of one of them losing immediately.
    prepareDatabase: (db) => {
      db.pragma('journal_mode = WAL')
      db.pragma('busy_timeout = 5000')
      // WAL's default (FULL) fsyncs on every commit. NORMAL is the documented
      // pairing: durable against process crash, which is the failure we care
      // about, and an order of magnitude faster on a graph written per keystroke.
      db.pragma('synchronous = NORMAL')
      db.pragma('foreign_keys = ON')
    },
  })
}

export function describeStore(config: StoreConfig): string {
  return config.driver === 'postgres'
    ? `postgres ${new URL(config.url).host}`
    : `sqlite ${config.file}`
}
