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
  /** `godot`, or null for a project that is documentation only. */
  engine: string | null
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// the game
// ---------------------------------------------------------------------------

export interface GameTemplateOption {
  key: string
  label: string
  description: string
  /** What you see the first time you press Play. The honest promise. */
  firstFrame: string
}

export interface EngineOption {
  key: string
  label: string
  available: boolean
  note: string
  templates: GameTemplateOption[]
}

export interface GodotStatus {
  binary: string | null
  version: string | null
  templates: boolean
  ready: boolean
  reason: string | null
}

export interface FileNode {
  path: string
  name: string
  dir: boolean
  bytes: number
  children?: FileNode[]
}

/**
 * Whichever engine this project turned out to be.
 *
 * Mirrors forge's `EngineStatus`. The Play surface reads only this — it does not
 * know which engines exist, which is what keeps "add a fourth engine" out of the
 * UI layer entirely.
 */
export interface EngineStatus {
  key: string
  label: string
  version: string | null
  ready: boolean
  reason: string | null
  /** Absolute path to the engine binary. Null for the bundled web engines. */
  binary: string | null
  /** Whether "run for real" launches a process or hands off to your browser. */
  native: 'process' | 'handoff'
}

export interface BuildStatus {
  engine: EngineStatus
  building: boolean
  /** A native run this studio started and can still stop. */
  running: boolean
  last: { ok: boolean; at: string; ms: number } | null
  playable: boolean
  /** The game's own resolution, however this engine records it. */
  viewport: { width: number; height: number } | null
}

export type BuildEvent =
  | { type: 'start'; engine: string; label?: string; version: string | null }
  | { type: 'log'; text: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; ok: boolean; ms: number }

export type RunEvent =
  | { type: 'start'; engine: string; label: string; native: 'process' | 'handoff' }
  | { type: 'log'; text: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; ok: boolean; code: number | null }

export interface CreateGameResult {
  project: Project
  root: string
  engine: string
  template: { key: string; label: string; firstFrame: string }
  init: {
    engine: string
    adopted: string[]
    grandfathered: number
    green: boolean
    blocked: string | null
    gate: string
  }
  git: boolean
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

export type FieldType =
  | 'string'
  | 'text'
  | 'markdown'
  | 'number'
  | 'boolean'
  | 'select'
  | 'multiselect'
  | 'ref'
  | 'reflist'
  | 'list'
  | 'url'
  | 'date'
  | 'color'
  | 'image'

export interface TypeField {
  key: string
  label: string
  type: FieldType
  required?: boolean
  options?: string[]
  refTypes?: string[]
  relation?: string
  help?: string
  summary?: boolean
}

export interface Trait {
  key: string
  label: string
  what: string
}

/**
 * A type: the schema for a category of thing.
 *
 * Three orthogonal axes, deliberately not collapsed into one: `group` decides
 * where it appears, `traits` decide which modules engage it, and the roles that
 * may write it live on the ROLES. Nothing here grants permission.
 */
export interface ObjectType {
  key: string
  label: string
  labelPlural: string
  group: string
  traits: string[]
  glyph: string
  description: string
  fields: TypeField[]
  bodyTemplate: string
  position: number
  source: string
}

export interface TypeWithUsage extends ObjectType {
  /** Named to match the server exactly. These types are hand-written, so a
      near-miss like `count` compiles fine and silently reads undefined. */
  objectCount: number
  writeRoles: string[]
  wildcardRoles: string[]
}

export interface GameObject {
  id: string
  ref: string
  typeKey: string
  title: string
  body: string
  fields: Record<string, unknown>
  aliases: string[]
  coverAssetId: string | null
  trust: string
  actor: string
  revision: number
  tombstoned: number
  createdAt: string
  updatedAt: string
}

export type RefEntity = 'object' | 'card' | 'asset' | 'prompt' | 'type' | 'role'
export type Surface = 'wiki' | 'board' | 'art' | 'schema' | 'roles'

export interface ResolvedRef {
  ref: string
  entity: RefEntity
  exists: boolean
  title: string
  subtitle: string
  glyph: string
  typeKey: string | null
  surface: Surface
  thumb: string | null
  tombstoned: boolean
}

export interface Link {
  id: string
  from: string
  relation: string
  to: string
  origin: 'prose' | 'field' | 'authored' | 'bulk'
  attrs: Record<string, unknown>
}

export interface Relation {
  key: string
  label: string
  inverseLabel: string
  fromTypes: string[]
  toTypes: string[]
  cardinality: string
}

/** Everything a page needs about one ref. Works for cards and art too. */
export interface RefContext {
  ref: string
  resolved: ResolvedRef
  object: GameObject | null
  type: ObjectType | null
  outgoing: Array<{ link: Link; target: ResolvedRef }>
  incoming: Array<{ link: Link; source: ResolvedRef }>
  /** How to name each relation in play, forwards and backwards. */
  vocabulary: Record<string, { label: string; inverseLabel: string }>
  unresolved: string[]
  assets: Asset[]
  prompts: Prompt[]
}

export interface SearchHit {
  ref: string
  entity: RefEntity
  title: string
  subtitle: string
  glyph: string
  snippet: string | null
  thumb: string | null
  score: number
}

export interface RoleScope {
  read: string[]
  write: string[]
  call: string[]
  spend: { usdPerCard: number; usdPerDay: number }
}

export interface Role {
  key: string
  label: string
  glyph: string
  description: string
  holderType: 'human' | 'agent' | 'unassigned'
  holderRef: string | null
  status: 'idle' | 'working' | 'blocked' | 'review'
  currentCardId: string | null
  scope: RoleScope
  brief: string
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
  roleKey: string
  columnKey: string
  position: number
  refs: string[]
  budgetUsd: number
  spentUsd: number
  claimedBy: string | null
}

export type AssetCategory = 'concept' | 'reference' | 'texture' | 'model' | 'icon' | 'audio'

export interface Asset {
  id: string
  slug: string
  objectRef: string | null
  title: string
  caption: string
  category: AssetCategory
  mimeType: string | null
  bytes: number
  width: number
  height: number
  position: number
  promptId: string | null
  trust: string
  createdAt: string
}

export interface Prompt {
  id: string
  slug: string
  objectRef: string | null
  title: string
  subject: string
  styleRef: string | null
  shot: string
  lighting: string
  detail: string
  negative: string
  composed: string
  status: string
  roleKey: string
  updatedAt: string
}

export interface Activity {
  id: string
  actor: string
  roleKey: string | null
  action: string
  target: string | null
  detail: Record<string, unknown>
  createdAt: string
}

export interface Stats {
  objects: number
  links: number
  cards: number
  prompts: number
  types: number
  roles: number
  assets: number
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

/** Who the studio says it is. An agent sends a role here and gets scope-checked. */
export interface ActingAs {
  actor: string
  role?: string | null
  card?: string | null
}

let acting: ActingAs = { actor: 'human:local', role: null, card: null }
export const setActingAs = (next: ActingAs): void => {
  acting = next
}
export const actingAs = (): ActingAs => acting

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'x-starframe-actor': acting.actor }
  if (acting.role) headers['x-starframe-role'] = acting.role
  if (acting.card) headers['x-starframe-card'] = acting.card
  if (token) headers['x-starframe-token'] = token
  return headers
}

/**
 * The session token.
 *
 * The server mints one per boot and hands it out on /health, which only an
 * allowlisted origin can read. Every mutating call carries it, so a page on
 * another site cannot make this API spawn an agent even if it reaches the port.
 *
 * Fetched lazily and shared: the first call that needs it blocks, the rest wait
 * on the same promise rather than starting a stampede of /health requests.
 */
let token = ''
let boot: Promise<string> | null = null

function fetchToken(): Promise<string> {
  boot ??= fetch('/api/health')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`health ${r.status}`))))
    .then((d: { token?: string }) => {
      token = d.token ?? ''
      return token
    })
    .catch((err: unknown) => {
      // Clear it so the next call retries instead of caching a failure forever.
      boot = null
      throw err
    })
  return boot
}

const headersFor = (extra?: HeadersInit): Record<string, string> => ({
  'content-type': 'application/json',
  ...authHeaders(),
  ...(extra as Record<string, string> | undefined),
})

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!token) await fetchToken()

  let res = await fetch(`/api${path}`, { ...init, headers: headersFor(init.headers) })

  // A stale token means the server restarted. One silent re-bootstrap turns
  // "everything is broken until you reload" into a hiccup nobody notices.
  if (res.status === 401) {
    token = ''
    boot = null
    await fetchToken()
    res = await fetch(`/api${path}`, { ...init, headers: headersFor(init.headers) })
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  const data: unknown = text ? JSON.parse(text) : null
  if (!res.ok) {
    const d = (data ?? {}) as Record<string, unknown>
    throw new ApiError(String(d.error ?? res.statusText), String(d.code ?? 'error'), res.status, d)
  }
  return data as T
}

const q = (params: Record<string, string | number | undefined | null>): string => {
  const usp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') usp.set(k, String(v))
  }
  const s = usp.toString()
  return s ? `?${s}` : ''
}

const body = (data: unknown): RequestInit => ({ body: JSON.stringify(data) })

/** Where an image lives. Same shape the server puts in `thumb`. */
export const assetSrc = (pid: string, assetId: string): string =>
  `/api/projects/${pid}/assets/${assetId}/raw`

export const api = {
  health: () => call<{ ok: boolean; store: string; schemaVersion: string }>('/health'),
  templates: () =>
    call<Array<{ key: string; label: string; description: string; types: number; roles: string[] }>>(
      '/templates',
    ),
  traits: () => call<Trait[]>('/traits'),

  projects: () => call<Project[]>('/projects'),
  project: (pid: string) => call<Project>(`/projects/${pid}`),
  createProject: (name: string, template: string) =>
    call<Project>('/projects', { method: 'POST', ...body({ name, template }) }),
  deleteProject: (pid: string) => call<void>(`/projects/${pid}`, { method: 'DELETE' }),
  stats: (pid: string) => call<Stats>(`/projects/${pid}/stats`),

  // ---- the game -----------------------------------------------------------
  engines: () => call<{ engines: EngineOption[]; godot: GodotStatus }>('/engines'),
  createGame: (input: {
    name: string
    engine: string
    gameTemplate: string
    template?: string
    location?: string | null
  }) => call<CreateGameResult>('/games', { method: 'POST', ...body(input) }),

  files: (pid: string) => call<{ root: string; tree: FileNode[] }>(`/projects/${pid}/files`),
  file: (pid: string, path: string) =>
    call<{ path: string; content: string; writable: boolean; reason: string | null }>(
      `/projects/${pid}/file${q({ path })}`,
    ),
  saveFile: (pid: string, path: string, content: string) =>
    call<{ path: string; bytes: number; created: boolean }>(`/projects/${pid}/file`, {
      method: 'PUT',
      ...body({ path, content }),
    }),

  buildStatus: (pid: string) => call<BuildStatus>(`/projects/${pid}/build`),
  stopBuild: (pid: string) =>
    call<{ stopped: boolean }>(`/projects/${pid}/build/stop`, { method: 'POST' }),
  stopRun: (pid: string) =>
    call<{ stopped: boolean }>(`/projects/${pid}/run/stop`, { method: 'POST' }),

  adoption: (pid: string) => call<AdoptionResponse>(`/projects/${pid}/adoption`),
  linkRepo: (pid: string, path: string | null) =>
    call<Project>(`/projects/${pid}/repo`, { method: 'PATCH', ...body({ path }) }),

  // ---- schema -------------------------------------------------------------
  types: (pid: string) => call<TypeWithUsage[]>(`/projects/${pid}/types`),
  createType: (pid: string, input: Partial<ObjectType> & { writeRoles?: string[] }) =>
    call<ObjectType>(`/projects/${pid}/types`, { method: 'POST', ...body(input) }),
  updateType: (pid: string, key: string, patch: Partial<ObjectType> & { writeRoles?: string[] }) =>
    call<ObjectType>(`/projects/${pid}/types/${key}`, { method: 'PATCH', ...body(patch) }),
  renameType: (pid: string, key: string, next: string) =>
    call<{ objects: number; links: number; cards: number }>(
      `/projects/${pid}/types/${key}/rename`,
      { method: 'POST', ...body({ key: next }) },
    ),
  deleteType: (pid: string, key: string) =>
    call<{ deleted: true }>(`/projects/${pid}/types/${key}`, { method: 'DELETE' }),

  // ---- wiki ---------------------------------------------------------------
  tree: (pid: string) =>
    call<Array<TypeWithUsage & { objects: Array<{ ref: string; title: string; coverAssetId: string | null }> }>>(
      `/projects/${pid}/tree`,
    ),
  objects: (pid: string, opts: { type?: string; q?: string; limit?: number } = {}) =>
    call<GameObject[]>(`/projects/${pid}/objects${q(opts)}`),
  object: (pid: string, ref: string) => call<RefContext>(`/projects/${pid}/object${q({ ref })}`),
  createObject: (
    pid: string,
    input: { typeKey: string; title: string; body?: string; fields?: Record<string, unknown> },
  ) => call<GameObject>(`/projects/${pid}/objects`, { method: 'POST', ...body(input) }),
  updateObject: (
    pid: string,
    ref: string,
    patch: {
      title?: string
      body?: string
      fields?: Record<string, unknown>
      coverAssetId?: string | null
      expectRevision?: number
    },
  ) => call<GameObject>(`/projects/${pid}/object${q({ ref })}`, { method: 'PATCH', ...body(patch) }),
  deleteObject: (pid: string, ref: string, mode: 'refuse' | 'tombstone' = 'refuse') =>
    call<{ deleted: boolean; tombstoned: boolean; backlinks: number }>(
      `/projects/${pid}/object${q({ ref, mode })}`,
      { method: 'DELETE' },
    ),

  // ---- the address space --------------------------------------------------
  resolve: (pid: string, refs: string[]) =>
    call<ResolvedRef[]>(`/projects/${pid}/refs/resolve`, { method: 'POST', ...body({ refs }) }),
  search: (
    pid: string,
    query: string,
    opts: { limit?: number; entities?: string[]; types?: string[] } = {},
  ) =>
    call<SearchHit[]>(
      `/projects/${pid}/search${q({
        q: query,
        limit: opts.limit,
        entities: opts.entities?.join(','),
        types: opts.types?.join(','),
      })}`,
    ),
  relations: (pid: string) => call<Relation[]>(`/projects/${pid}/relations`),
  createRelation: (pid: string, input: { key: string; label?: string; inverseLabel?: string }) =>
    call<Relation>(`/projects/${pid}/relations`, { method: 'POST', ...body(input) }),
  brokenLinks: (pid: string) =>
    call<Array<{ id: string; from: string; relation: string; to: string }>>(
      `/projects/${pid}/links/broken`,
    ),
  addLink: (pid: string, input: { from: string; relation: string; to: string }) =>
    call<Link>(`/projects/${pid}/links`, { method: 'POST', ...body(input) }),
  removeLink: (pid: string, id: string) =>
    call<void>(`/projects/${pid}/links/${id}`, { method: 'DELETE' }),

  // ---- roles --------------------------------------------------------------
  roles: (pid: string) => call<Role[]>(`/projects/${pid}/roles`),
  updateRole: (pid: string, key: string, patch: Partial<Role>) =>
    call<Role>(`/projects/${pid}/roles/${key}`, { method: 'PATCH', ...body(patch) }),
  takeRole: (pid: string, key: string) =>
    call<Role>(`/projects/${pid}/roles/${key}/take`, { method: 'POST' }),
  assignRole: (pid: string, key: string, type: string, ref: string | null) =>
    call<Role>(`/projects/${pid}/roles/${key}/assign`, { method: 'POST', ...body({ type, ref }) }),

  // ---- board --------------------------------------------------------------
  board: (pid: string) => call<{ columns: BoardColumn[]; cards: Card[] }>(`/projects/${pid}/board`),
  createCard: (
    pid: string,
    input: { title: string; body?: string; roleKey: string; columnKey?: string; budgetUsd?: number; refs?: string[] },
  ) => call<Card>(`/projects/${pid}/cards`, { method: 'POST', ...body(input) }),
  updateCard: (pid: string, id: string, patch: Partial<Card>) =>
    call<Card>(`/projects/${pid}/cards/${id}`, { method: 'PATCH', ...body(patch) }),
  moveCard: (pid: string, id: string, columnKey: string) =>
    call<Card>(`/projects/${pid}/cards/${id}/move`, { method: 'POST', ...body({ columnKey }) }),
  claimCard: (pid: string, id: string) =>
    call<Card>(`/projects/${pid}/cards/${id}/claim`, { method: 'POST' }),
  releaseCard: (pid: string, id: string) =>
    call<Card>(`/projects/${pid}/cards/${id}/release`, { method: 'POST' }),
  deleteCard: (pid: string, id: string) =>
    call<void>(`/projects/${pid}/cards/${id}`, { method: 'DELETE' }),
  nextCard: (pid: string, role: string) => call<Card | null>(`/projects/${pid}/board/next${q({ role })}`),

  // ---- art ----------------------------------------------------------------
  assets: (pid: string, opts: { objectRef?: string; promptId?: string; unbound?: string } = {}) =>
    call<Asset[]>(`/projects/${pid}/assets${q(opts)}`),
  /**
   * Upload raw bytes. Not JSON — the file IS the body, so a drag-and-drop is
   * one request with no encoding step and no form library.
   */
  uploadAsset: async (
    pid: string,
    file: File,
    opts: { objectRef?: string; title?: string; category?: string; promptId?: string } = {},
  ): Promise<Asset> => {
    // This path posts raw bytes rather than going through `call`, so it has to
    // bootstrap the session token itself or the guard refuses the upload.
    if (!token) await fetchToken()
    const res = await fetch(
      `/api/projects/${pid}/assets${q({
        title: opts.title ?? file.name.replace(/\.[^.]+$/, ''),
        objectRef: opts.objectRef,
        category: opts.category,
        promptId: opts.promptId,
      })}`,
      {
        method: 'POST',
        headers: { 'content-type': file.type || 'application/octet-stream', ...authHeaders() },
        body: file,
      },
    )
    const text = await res.text()
    const data: unknown = text ? JSON.parse(text) : null
    if (!res.ok) {
      const d = (data ?? {}) as Record<string, unknown>
      throw new ApiError(String(d.error ?? res.statusText), String(d.code ?? 'error'), res.status, d)
    }
    return data as Asset
  },
  updateAsset: (pid: string, id: string, patch: Partial<Asset>) =>
    call<Asset>(`/projects/${pid}/assets/${id}`, { method: 'PATCH', ...body(patch) }),
  setCover: (pid: string, id: string) =>
    call<Asset>(`/projects/${pid}/assets/${id}/cover`, { method: 'POST' }),
  deleteAsset: (pid: string, id: string) =>
    call<{ deleted: true }>(`/projects/${pid}/assets/${id}`, { method: 'DELETE' }),

  prompts: (pid: string, objectRef?: string) =>
    call<Prompt[]>(`/projects/${pid}/prompts${q({ objectRef })}`),
  styles: (pid: string) =>
    call<Array<{ ref: string; title: string; typeKey: string }>>(`/projects/${pid}/styles`),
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

  agents: () => call<{ defaultAgent: string | null; agents: AgentStatus[] }>('/agents'),
  settings: () => call<Settings>('/settings'),
  saveSettings: (patch: SettingsPatch) =>
    call<Settings>('/settings', { method: 'PUT', ...body(patch) }),
  stopChat: (pid: string) =>
    call<{ stopped: boolean }>(`/projects/${pid}/chat/stop`, { method: 'POST' }),
}

// ---------------------------------------------------------------------------
// agents
// ---------------------------------------------------------------------------

export interface AgentStatus {
  key: string
  label: string
  kind: 'cli' | 'api'
  enabled: boolean
  verified: boolean
  available: boolean
  reason: string
  detail: string
}

export interface Settings {
  version: number
  defaultAgent: string | null
  agents: Array<{
    key: string
    label: string
    kind: 'cli' | 'api'
    enabled: boolean
    verified: boolean
    command?: string
    mcp?: string
    provider?: string
    model?: string
  }>
  providers: {
    anthropic: { configured: boolean; source: 'env' | 'file' | 'none'; hint: string }
  }
  mcp: { available: boolean; command: string; args: string[]; env: Record<string, string> }
}

export interface SettingsPatch {
  defaultAgent?: string | null
  enable?: Record<string, boolean>
  model?: Record<string, string>
  anthropicApiKey?: string
  clearAnthropicApiKey?: boolean
}

/** Mirrors the server's closed union. The panel renders these and nothing else. */
export type ChatEvent =
  | { type: 'start'; agent: string; role: string | null; runner: 'cli' | 'api' }
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string; ok: boolean; denied: boolean }
  | { type: 'error'; code: string; message: string }
  | {
      type: 'done'
      ok: boolean
      reason: 'end' | 'empty' | 'error' | 'aborted' | 'timeout'
      costUsd?: number
    }

/**
 * The chat stream.
 *
 * SSE over POST, so EventSource is out: it can only GET and cannot send the
 * session token. This reads the body as a stream directly, which also means the
 * AbortSignal genuinely cancels the run rather than just hiding it.
 */
export const streamChat = (
  pid: string,
  input: { prompt: string; agent?: string | null },
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> =>
  postSse<ChatEvent>(
    `/api/projects/${pid}/chat`,
    { prompt: input.prompt, agent: input.agent ?? undefined },
    onEvent,
    signal,
  )

/**
 * The build stream.
 *
 * Same transport as the chat, and that is the point: a build is a long-running
 * thing whose output is the only evidence it is alive, exactly like an agent
 * turn. Nothing here knows which engine it is.
 */
export const streamBuild = (
  pid: string,
  onEvent: (event: BuildEvent) => void,
  signal: AbortSignal,
): Promise<void> => postSse<BuildEvent>(`/api/projects/${pid}/build`, {}, onEvent, signal)

/**
 * The native run stream.
 *
 * Aborting this signal does NOT stop the game — it only stops listening, which
 * is the opposite of what aborting a build does. Deliberately: a build is work
 * being done for you and is worth abandoning when you look away; a running game
 * is a window you are about to click into. Stopping it is `stopRun`.
 */
export const streamRun = (
  pid: string,
  onEvent: (event: RunEvent) => void,
  signal: AbortSignal,
): Promise<void> => postSse<RunEvent>(`/api/projects/${pid}/run`, {}, onEvent, signal)

/** Where a built game is served from. Same-origin, so the iframe needs no token. */
export const playSrc = (pid: string, cacheBust: number): string =>
  `/api/projects/${pid}/play/index.html?v=${cacheBust}`

async function postSse<T>(
  url: string,
  payload: unknown,
  onEvent: (event: T) => void,
  signal: AbortSignal,
): Promise<void> {
  if (!token) await fetchToken()

  const send = (): Promise<Response> =>
    fetch(url, { method: 'POST', headers: headersFor(), body: JSON.stringify(payload), signal })

  let res = await send()

  // The same one-shot re-bootstrap `call` does. Streams need it MORE, not less:
  // a stale token here kills a build or an agent run outright, and the user's
  // only clue is a toast telling them to reload — which loses whatever they were
  // in the middle of. Safe to replay because nothing has started server-side yet.
  if (res.status === 401) {
    token = ''
    boot = null
    await fetchToken()
    res = await send()
  }

  if (!res.ok || !res.body) {
    const text = await res.text()
    let d: Record<string, unknown> = {}
    try {
      d = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      d = { error: text }
    }
    throw new ApiError(
      String(d.error ?? res.statusText),
      String(d.code ?? 'error'),
      res.status,
      d,
    )
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })

    // SSE frames are separated by a blank line; a chunk can split one anywhere.
    let sep: number
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, sep)
      buf = buf.slice(sep + 2)
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data: ')) continue
        try {
          onEvent(JSON.parse(line.slice(6)) as T)
        } catch {
          // A frame we cannot parse is not worth killing a live run over.
        }
      }
    }
  }
}
