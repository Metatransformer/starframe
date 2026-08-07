/**
 * The client. Deliberately thin and typed by hand rather than importing the
 * server packages: the web app must never depend on core, or the "studio, CLI
 * and MCP are peers over the store" rule quietly becomes "the studio is the
 * real one and everything else is a client".
 */

export interface Project {
  id: string
  name: string
  schemaVersion: string
  modules: string[]
  template: string | null
  /** Absolute path to the game repo this project is a lens on. Null until linked. */
  repoPath: string | null
  createdAt: string
  updatedAt: string
}

/**
 * One rung of the adoption ladder. Mirrors `@starframe/cli`'s `Rung` — hand-typed
 * for the same reason the rest of this file is: the studio is a peer of the CLI
 * over the store, not a privileged client that gets to import its internals.
 */
export interface Rung {
  layer: string
  label: string
  governed: boolean
  implemented: boolean
  what: string
  /** Priced in this layer's own units. Never a ratio, never a percentage. */
  amount: number | null
  clean: boolean
  regression: number
}

export interface Adoption {
  project: string
  engine: string
  engineLabel: string
  rungs: Rung[]
  grandfathered: number
  green: boolean
}

export interface AdoptionResponse {
  linked: boolean
  repoPath: string | null
  /** Null when the repo is linked but has no `starframe.json` yet. */
  adoption: Adoption | null
}

export interface KindField {
  key: string
  label: string
  type: 'string' | 'text' | 'number' | 'boolean' | 'select' | 'ref' | 'list'
  options?: string[]
  help?: string
}

export interface Kind {
  key: string
  label: string
  labelPlural: string
  hat: string
  glyph: string
  fields: KindField[]
}

export interface GraphNode {
  id: string
  ref: string
  kindKey: string
  title: string
  body: string
  fields: Record<string, unknown>
  trust: string
  actor: string
  revision: number
  tombstoned: number
  updatedAt: string
}

export interface Edge {
  id: string
  subject: string
  predicate: string
  object: string
}

export interface NodeContext {
  node: GraphNode
  outgoing: Array<{ edge: Edge; target: GraphNode | null }>
  incoming: Array<{ edge: Edge; source: GraphNode | null }>
  unresolved: string[]
}

export interface HatScope {
  read: string[]
  write: string[]
  call: string[]
  spend: { usdPerCard: number; usdPerDay: number }
}

export interface Hat {
  key: string
  label: string
  glyph: string
  description: string
  holderType: 'human' | 'agent' | 'unassigned'
  holderRef: string | null
  status: 'idle' | 'working' | 'blocked' | 'review'
  currentCardId: string | null
  scope: HatScope
  spentToday: number
  enabled: number
}

export interface BoardColumn {
  key: string
  label: string
  position: number
  wipLimit: number
  isReady: number
  isDone: number
}

export interface Card {
  id: string
  number: number
  title: string
  body: string
  hatKey: string
  columnKey: string
  position: number
  refs: string[]
  budgetUsd: number
  spentUsd: number
  claimedBy: string | null
}

export interface Prompt {
  id: string
  nodeRef: string | null
  title: string
  subject: string
  styleRef: string | null
  shot: string
  lighting: string
  detail: string
  negative: string
  composed: string
  status: string
  hatKey: string
  updatedAt: string
}

export interface Activity {
  id: string
  actor: string
  hatKey: string | null
  action: string
  target: string | null
  detail: Record<string, unknown>
  createdAt: string
}

export interface Stats {
  nodes: number
  edges: number
  cards: number
  prompts: number
  kinds: number
  hats: number
  brokenLinks: number
  spentToday: number
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly detail: Record<string, unknown>,
  ) {
    super(message)
  }
}

/** Who the studio says it is. An agent sends a hat here and gets scope-checked. */
export interface ActingAs {
  actor: string
  hat?: string | null
  card?: string | null
}

let acting: ActingAs = { actor: 'human:local', hat: null, card: null }
export const setActingAs = (next: ActingAs): void => {
  acting = next
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-starframe-actor': acting.actor,
  }
  if (acting.hat) headers['x-starframe-hat'] = acting.hat
  if (acting.card) headers['x-starframe-card'] = acting.card

  const res = await fetch(`/api${path}`, { ...init, headers: { ...headers, ...init.headers } })
  if (res.status === 204) return undefined as T
  const text = await res.text()
  const data: unknown = text ? JSON.parse(text) : null
  if (!res.ok) {
    const d = (data ?? {}) as Record<string, unknown>
    throw new ApiError(
      String(d.error ?? res.statusText),
      String(d.code ?? 'error'),
      res.status,
      d,
    )
  }
  return data as T
}

const q = (params: Record<string, string | number | undefined>): string => {
  const usp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') usp.set(k, String(v))
  const s = usp.toString()
  return s ? `?${s}` : ''
}

const body = (data: unknown): RequestInit => ({ body: JSON.stringify(data) })

export const api = {
  health: () => call<{ ok: boolean; store: string; schemaVersion: string }>('/health'),
  templates: () =>
    call<Array<{ key: string; label: string; description: string; kinds: number; hats: string[] }>>(
      '/templates',
    ),

  projects: () => call<Project[]>('/projects'),
  project: (pid: string) => call<Project>(`/projects/${pid}`),
  createProject: (name: string, template: string) =>
    call<Project>('/projects', { method: 'POST', ...body({ name, template }) }),
  deleteProject: (pid: string) => call<void>(`/projects/${pid}`, { method: 'DELETE' }),
  stats: (pid: string) => call<Stats>(`/projects/${pid}/stats`),

  adoption: (pid: string) => call<AdoptionResponse>(`/projects/${pid}/adoption`),
  linkRepo: (pid: string, path: string | null) =>
    call<Project>(`/projects/${pid}/repo`, { method: 'PATCH', ...body({ path }) }),

  kinds: (pid: string) => call<Kind[]>(`/projects/${pid}/kinds`),
  nodes: (pid: string, opts: { kind?: string; q?: string } = {}) =>
    call<GraphNode[]>(`/projects/${pid}/nodes${q({ kind: opts.kind, q: opts.q })}`),
  node: (pid: string, ref: string) => call<NodeContext>(`/projects/${pid}/node${q({ ref })}`),
  createNode: (pid: string, input: { kindKey: string; title: string; body?: string }) =>
    call<GraphNode>(`/projects/${pid}/nodes`, { method: 'POST', ...body(input) }),
  updateNode: (
    pid: string,
    ref: string,
    patch: { title?: string; body?: string; fields?: Record<string, unknown>; expectRevision?: number },
  ) => call<GraphNode>(`/projects/${pid}/node${q({ ref })}`, { method: 'PATCH', ...body(patch) }),
  deleteNode: (pid: string, ref: string, mode: 'refuse' | 'tombstone' = 'refuse') =>
    call<{ deleted: boolean; tombstoned: boolean; backlinks: number }>(
      `/projects/${pid}/node${q({ ref, mode })}`,
      { method: 'DELETE' },
    ),

  hats: (pid: string) => call<Hat[]>(`/projects/${pid}/hats`),
  takeHat: (pid: string, key: string) =>
    call<Hat>(`/projects/${pid}/hats/${key}/take`, { method: 'POST' }),
  assignHat: (pid: string, key: string, type: string, ref: string | null) =>
    call<Hat>(`/projects/${pid}/hats/${key}/assign`, { method: 'POST', ...body({ type, ref }) }),

  board: (pid: string) =>
    call<{ columns: BoardColumn[]; cards: Card[] }>(`/projects/${pid}/board`),
  createCard: (
    pid: string,
    input: { title: string; hatKey: string; columnKey?: string; budgetUsd?: number; refs?: string[] },
  ) => call<Card>(`/projects/${pid}/cards`, { method: 'POST', ...body(input) }),
  moveCard: (pid: string, id: string, columnKey: string) =>
    call<Card>(`/projects/${pid}/cards/${id}/move`, { method: 'POST', ...body({ columnKey }) }),
  claimCard: (pid: string, id: string) =>
    call<Card>(`/projects/${pid}/cards/${id}/claim`, { method: 'POST' }),
  releaseCard: (pid: string, id: string) =>
    call<Card>(`/projects/${pid}/cards/${id}/release`, { method: 'POST' }),
  deleteCard: (pid: string, id: string) =>
    call<void>(`/projects/${pid}/cards/${id}`, { method: 'DELETE' }),
  nextCard: (pid: string, hat: string) =>
    call<Card | null>(`/projects/${pid}/board/next${q({ hat })}`),

  prompts: (pid: string, nodeRef?: string) =>
    call<Prompt[]>(`/projects/${pid}/prompts${q({ nodeRef })}`),
  createPrompt: (pid: string, input: Record<string, unknown>) =>
    call<Prompt>(`/projects/${pid}/prompts`, { method: 'POST', ...body(input) }),
  updatePrompt: (pid: string, id: string, patch: Record<string, unknown>) =>
    call<Prompt>(`/projects/${pid}/prompts/${id}`, { method: 'PATCH', ...body(patch) }),
  deletePrompt: (pid: string, id: string) =>
    call<void>(`/projects/${pid}/prompts/${id}`, { method: 'DELETE' }),
  recompose: (pid: string, styleRef: string) =>
    call<{ recomposed: number }>(`/projects/${pid}/prompts/recompose`, {
      method: 'POST',
      ...body({ styleRef }),
    }),

  activity: (pid: string, limit = 40) =>
    call<Activity[]>(`/projects/${pid}/activity${q({ limit })}`),
}
