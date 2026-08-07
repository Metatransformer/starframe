import {
  Activity,
  Asset,
  BoardColumn,
  Card,
  createDataSource,
  Edge,
  GraphNode,
  Hat,
  Kind,
  Predicate,
  Project,
  Prompt,
  describeStore,
  type StoreConfig,
} from '@starframe/db'
import type { DataSource, Repository } from 'typeorm'

export interface Ctx {
  ds: DataSource
  store: string
  projects: Repository<Project>
  kinds: Repository<Kind>
  predicates: Repository<Predicate>
  nodes: Repository<GraphNode>
  edges: Repository<Edge>
  hats: Repository<Hat>
  columns: Repository<BoardColumn>
  cards: Repository<Card>
  prompts: Repository<Prompt>
  assets: Repository<Asset>
  activity: Repository<Activity>
}

export async function createContext(config: StoreConfig): Promise<Ctx> {
  const ds = createDataSource(config)
  await ds.initialize()
  return {
    ds,
    store: describeStore(config),
    projects: ds.getRepository(Project),
    kinds: ds.getRepository(Kind),
    predicates: ds.getRepository(Predicate),
    nodes: ds.getRepository(GraphNode),
    edges: ds.getRepository(Edge),
    hats: ds.getRepository(Hat),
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
