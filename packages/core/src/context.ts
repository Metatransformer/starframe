import {
  Activity,
  Asset,
  BoardColumn,
  Card,
  GameObject,
  Link,
  ObjectType,
  Project,
  Prompt,
  Relation,
  Role,
  assetRootFromEnv,
  createDataSource,
  describeStore,
  type StoreConfig,
} from '@starframe/db'
import type { DataSource, Repository } from 'typeorm'

export interface Ctx {
  ds: DataSource
  store: string
  /** Directory that holds uploaded and generated art. */
  assetRoot: string
  projects: Repository<Project>
  types: Repository<ObjectType>
  relations: Repository<Relation>
  objects: Repository<GameObject>
  links: Repository<Link>
  roles: Repository<Role>
  columns: Repository<BoardColumn>
  cards: Repository<Card>
  prompts: Repository<Prompt>
  assets: Repository<Asset>
  activity: Repository<Activity>
}

export async function createContext(
  config: StoreConfig,
  assetRoot = assetRootFromEnv(),
): Promise<Ctx> {
  const ds = createDataSource(config)
  await ds.initialize()
  return {
    ds,
    store: describeStore(config),
    assetRoot,
    projects: ds.getRepository(Project),
    types: ds.getRepository(ObjectType),
    relations: ds.getRepository(Relation),
    objects: ds.getRepository(GameObject),
    links: ds.getRepository(Link),
    roles: ds.getRepository(Role),
    columns: ds.getRepository(BoardColumn),
    cards: ds.getRepository(Card),
    prompts: ds.getRepository(Prompt),
    assets: ds.getRepository(Asset),
    activity: ds.getRepository(Activity),
  }
}

/** Errors that map to a specific HTTP status rather than a 500. */
export class StarframeError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly detail: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'StarframeError'
  }
}

export const notFound = (what: string): StarframeError =>
  new StarframeError(`${what} not found`, 'not_found', 404)

export const badRequest = (msg: string, detail: Record<string, unknown> = {}): StarframeError =>
  new StarframeError(msg, 'bad_request', 400, detail)

export const conflict = (msg: string, detail: Record<string, unknown> = {}): StarframeError =>
  new StarframeError(msg, 'conflict', 409, detail)

export const forbidden = (msg: string, detail: Record<string, unknown> = {}): StarframeError =>
  new StarframeError(msg, 'scope_denied', 403, detail)

export const tooLarge = (msg: string, detail: Record<string, unknown> = {}): StarframeError =>
  new StarframeError(msg, 'too_large', 413, detail)
