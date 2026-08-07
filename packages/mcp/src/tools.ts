import {
  addEdge,
  claimCard,
  createCard,
  createNode,
  createPrompt,
  crew,
  deleteNode,
  listCards,
  listColumns,
  listHats,
  listKinds,
  listNodes,
  listPrompts,
  listProjects,
  getProject,
  moveCard,
  nextCard,
  nodeContext,
  projectStats,
  queryNodes,
  recentActivity,
  recomposeForStyle,
  releaseCard,
  removeEdge,
  updateCard,
  updateNode,
  updatePrompt,
  badRequest,
  type Actor,
  type Ctx,
} from '@starframe/core'
import { z } from 'zod'

/**
 * One MCP connection.
 *
 * A connection is bound to a hat for its whole life, and the hat is the ceiling:
 * every mutation below routes through the same `assertCanWrite` the studio does,
 * so an agent connected as `art-director` is structurally incapable of editing
 * combat systems. There is deliberately no tool that changes the hat — an agent
 * that could widen its own scope has no scope.
 */
export class Session {
  private active: string | null

  constructor(
    readonly ctx: Ctx,
    readonly actor: Actor,
    boundProject: string | null,
  ) {
    this.active = boundProject
  }

  get projectId(): string | null {
    return this.active
  }

  use(projectId: string): void {
    this.active = projectId
  }

  /**
   * The project every graph tool needs. Named rather than defaulted, because a
   * tool that silently picks "the first project" writes a character into
   * somebody else's game.
   */
  project(): string {
    if (!this.active) {
      throw badRequest(
        'no project selected — call project.list, then project.use with the id you want',
      )
    }
    return this.active
  }
}

export interface ToolDef {
  name: string
  title: string
  description: string
  /** zod raw shape. The MCP SDK turns this into the JSON Schema clients see. */
  input: z.ZodRawShape
  /** Advertised to clients so a read-only agent can be given read-only tools. */
  readOnly: boolean
  run: (session: Session, args: Record<string, unknown>) => Promise<unknown>
}

/**
 * Keeps each handler's args typed against its own shape while the registry stays
 * a flat homogeneous array. The re-parse is intentional: the SDK validates too,
 * but this way a handler is safe when called from the in-process bridge the
 * chat bar's API runner uses, which does not go through the SDK at all.
 */
function tool<S extends z.ZodRawShape>(def: {
  name: string
  title: string
  description: string
  input: S
  readOnly: boolean
  run: (session: Session, args: z.infer<z.ZodObject<S>>) => Promise<unknown>
}): ToolDef {
  const schema = z.object(def.input)
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    input: def.input,
    readOnly: def.readOnly,
    run: (session, raw) => def.run(session, schema.parse(raw ?? {})),
  }
}

// Entities carry storage bookkeeping an agent should not spend tokens reading.
// These projections are the agent-facing shape of each record.

const nodeView = (n: {
  ref: string
  kindKey: string
  title: string
  body: string
  fields: Record<string, unknown>
  trust: string
  revision: number
  tombstoned: number
  updatedAt: string
}) => ({
  ref: n.ref,
  kind: n.kindKey,
  title: n.title,
  body: n.body,
  fields: n.fields,
  trust: n.trust,
  revision: n.revision,
  tombstoned: n.tombstoned === 1,
  updatedAt: n.updatedAt,
})

const nodeBrief = (n: { ref: string; kindKey: string; title: string; updatedAt: string }) => ({
  ref: n.ref,
  kind: n.kindKey,
  title: n.title,
  updatedAt: n.updatedAt,
})

const cardView = (c: {
  id: string
  number: number
  title: string
  body: string
  hatKey: string
  columnKey: string
  refs: string[]
  budgetUsd: number
  spentUsd: number
  blockedBy: string[]
  claimedBy: string | null
  gate: unknown
}) => ({
  id: c.id,
  number: c.number,
  title: c.title,
  body: c.body,
  hat: c.hatKey,
  column: c.columnKey,
  refs: c.refs,
  budgetUsd: c.budgetUsd,
  spentUsd: c.spentUsd,
  blockedBy: c.blockedBy,
  claimedBy: c.claimedBy,
  gate: c.gate,
})

const REF = z.string().describe('A node ref, `kind:namespace/slug` — e.g. place:main/eastmarch')

// ---------------------------------------------------------------------------
// project
// ---------------------------------------------------------------------------

const projectTools: ToolDef[] = [
  tool({
    name: 'project_list',
    title: 'List projects',
    description:
      'Every project on this Starframe instance. Use when you do not already know the project id.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const projects = await listProjects(s.ctx)
      return {
        active: s.projectId,
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          template: p.template,
          modules: p.modules,
          updatedAt: p.updatedAt,
        })),
      }
    },
  }),
  tool({
    name: 'project_use',
    title: 'Select the active project',
    description:
      'Point this session at a project. Every later graph, board and art call operates on it.',
    input: { projectId: z.string() },
    readOnly: true,
    run: async (s, a) => {
      const project = await getProject(s.ctx, a.projectId)
      s.use(project.id)
      return { active: project.id, name: project.name, template: project.template }
    },
  }),
  tool({
    name: 'project_get',
    title: 'Read the active project',
    description: 'Name, template, installed modules and schema version of the active project.',
    input: {},
    readOnly: true,
    run: async (s) => getProject(s.ctx, s.project()),
  }),
  tool({
    name: 'project_stats',
    title: 'Project health',
    description:
      'Counts of nodes, edges, cards, prompts, kinds and hats, plus broken links and spend today. ' +
      'Read this before a large piece of work — broken links are the usual sign a generated graph has rotted.',
    input: {},
    readOnly: true,
    run: async (s) => projectStats(s.ctx, s.project()),
  }),
  tool({
    name: 'project_activity',
    title: 'Recent activity',
    description:
      'The audit trail: who wrote what, under which hat, and every scope denial. ' +
      'A run of `scope.denied` rows means a hat is fighting its scope.',
    input: { limit: z.number().int().min(1).max(200).optional() },
    readOnly: true,
    run: async (s, a) => recentActivity(s.ctx, s.project(), a.limit ?? 40),
  }),
]

// ---------------------------------------------------------------------------
// graph
// ---------------------------------------------------------------------------

const graphTools: ToolDef[] = [
  tool({
    name: 'graph_kinds',
    title: 'List kinds',
    description:
      'The kinds this project declares, with their fields. The kernel is genre-free: a kind is ' +
      'project data, so read this before creating anything rather than assuming a schema.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const kinds = await listKinds(s.ctx, s.project())
      return kinds.map((k) => ({
        key: k.key,
        label: k.label,
        labelPlural: k.labelPlural,
        hat: k.hat,
        fields: k.fields,
      }))
    },
  }),
  tool({
    name: 'graph_predicates',
    title: 'List predicates',
    description:
      'The declared edge vocabulary: which predicate may run from which kind to which kind. ' +
      'An edge whose predicate is undeclared is refused, so check here before graph_add_edge.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const rows = await s.ctx.predicates.find({ where: { projectId: s.project() } })
      return rows.map((p) => ({
        key: p.key,
        label: p.label,
        inverseLabel: p.inverseLabel,
        domain: p.domain,
        range: p.range,
        cardinality: p.cardinality,
      }))
    },
  }),
  tool({
    name: 'graph_search',
    title: 'Search nodes',
    description: 'Nodes by kind and/or title substring, newest first. Returns briefs, not bodies.',
    input: {
      kind: z.string().optional(),
      q: z.string().optional().describe('case-insensitive substring of the title'),
      limit: z.number().int().min(1).max(200).optional(),
    },
    readOnly: true,
    run: async (s, a) => {
      const nodes = await listNodes(s.ctx, s.project(), {
        kindKey: a.kind,
        q: a.q,
        limit: a.limit ?? 50,
      })
      return nodes.map(nodeBrief)
    },
  }),
  tool({
    name: 'graph_node',
    title: 'Read a node in context',
    description:
      'The full node plus its outgoing and incoming edges and any unresolved references. ' +
      'Aliases resolve, so an old ref still finds the node. This is the read to make before an edit.',
    input: { ref: REF },
    readOnly: true,
    run: async (s, a) => {
      const c = await nodeContext(s.ctx, s.project(), a.ref)
      return {
        node: nodeView(c.node),
        outgoing: c.outgoing.map((o) => ({
          predicate: o.edge.predicate,
          object: o.edge.object,
          title: o.target?.title ?? null,
          resolved: Boolean(o.target),
        })),
        incoming: c.incoming.map((i) => ({
          predicate: i.edge.predicate,
          subject: i.edge.subject,
          title: i.source?.title ?? null,
        })),
        unresolved: c.unresolved,
      }
    },
  }),
  tool({
    name: 'graph_query',
    title: 'Query the graph',
    description:
      'A declarative selector over nodes and edges — the relational read. Combine a kind, a title ' +
      'substring, a field equality and a link constraint; every clause given must hold. ' +
      'Example: every character who resides_in place:main/eastmarch — ' +
      '{ kind: "character", linkedTo: { predicate: "resides_in", ref: "place:main/eastmarch" } }.',
    input: {
      kind: z.string().optional(),
      titleContains: z.string().optional(),
      field: z
        .object({ key: z.string(), equals: z.union([z.string(), z.number(), z.boolean()]) })
        .optional()
        .describe('match a declared field exactly'),
      linkedTo: z
        .object({ predicate: z.string().optional(), ref: REF })
        .optional()
        .describe('the node points AT this ref'),
      linkedFrom: z
        .object({ predicate: z.string().optional(), ref: REF })
        .optional()
        .describe('this ref points AT the node'),
      includeTombstoned: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    readOnly: true,
    run: async (s, a) => {
      // The selector itself lives in core: the studio and the agent must not be
      // able to disagree about what a query means.
      const nodes = await queryNodes(s.ctx, s.project(), {
        kindKey: a.kind,
        titleContains: a.titleContains,
        field: a.field,
        linkedTo: a.linkedTo,
        linkedFrom: a.linkedFrom,
        includeTombstoned: a.includeTombstoned,
        limit: a.limit,
      })
      return { count: nodes.length, nodes: nodes.map(nodeBrief) }
    },
  }),
  tool({
    name: 'graph_create_node',
    title: 'Create a node',
    description:
      'Create a node of a declared kind. Refused unless the hat you are wearing may write that ' +
      'kind. `[[refs]]` in the body become real edges on save, so link as you write.',
    input: {
      kind: z.string(),
      title: z.string(),
      body: z.string().optional(),
      fields: z.record(z.unknown()).optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const node = await createNode(s.ctx, s.project(), s.actor, {
        kindKey: a.kind,
        title: a.title,
        body: a.body,
        fields: a.fields,
      })
      return nodeView(node)
    },
  }),
  tool({
    name: 'graph_update_node',
    title: 'Update a node',
    description:
      'Patch title, body or fields. Pass expectRevision (from graph_node) and a concurrent change ' +
      'is refused as a conflict rather than silently overwritten — always do this after a read.',
    input: {
      ref: REF,
      title: z.string().optional(),
      body: z.string().optional(),
      fields: z.record(z.unknown()).optional(),
      expectRevision: z.number().int().optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const node = await updateNode(
        s.ctx,
        s.project(),
        s.actor,
        a.ref,
        { title: a.title, body: a.body, fields: a.fields },
        a.expectRevision,
      )
      return nodeView(node)
    },
  }),
  tool({
    name: 'graph_delete_node',
    title: 'Delete a node',
    description:
      'Refused by default when anything still links here. mode="tombstone" keeps the ref ' +
      'resolving and reports the backlink count, which is what you want when a link may be read later.',
    input: { ref: REF, mode: z.enum(['refuse', 'tombstone']).optional() },
    readOnly: false,
    run: async (s, a) => deleteNode(s.ctx, s.project(), s.actor, a.ref, a.mode ?? 'refuse'),
  }),
  tool({
    name: 'graph_add_edge',
    title: 'Add an edge',
    description:
      'Assert subject-predicate-object. The predicate must be declared and its domain and range ' +
      'are checked, so this refuses rather than producing a triple nobody can query.',
    input: {
      subject: REF,
      predicate: z.string(),
      object: REF,
      attrs: z.record(z.unknown()).optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const edge = await addEdge(s.ctx, s.project(), s.actor, {
        subject: a.subject,
        predicate: a.predicate,
        object: a.object,
        attrs: a.attrs,
      })
      return { id: edge.id, subject: edge.subject, predicate: edge.predicate, object: edge.object }
    },
  }),
  tool({
    name: 'graph_remove_edge',
    title: 'Remove an edge',
    description:
      'Delete one edge by id. Edges derived from `[[refs]]` in prose come back on the next save of ' +
      'that node — remove the link from the body instead.',
    input: { edgeId: z.string() },
    readOnly: false,
    run: async (s, a) => {
      await removeEdge(s.ctx, s.project(), s.actor, a.edgeId)
      return { removed: a.edgeId }
    },
  }),
]

// ---------------------------------------------------------------------------
// board
// ---------------------------------------------------------------------------

const boardTools: ToolDef[] = [
  tool({
    name: 'board_columns',
    title: 'List board columns',
    description:
      'Columns are project data, not an enum. isReady marks where work may be picked up; isDone ' +
      'marks completion. Read this before moving a card.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const cols = await listColumns(s.ctx, s.project())
      return cols.map((c) => ({
        key: c.key,
        label: c.label,
        wipLimit: c.wipLimit,
        isReady: c.isReady === 1,
        isDone: c.isDone === 1,
      }))
    },
  }),
  tool({
    name: 'board_cards',
    title: 'List cards',
    description: 'Every card, optionally filtered to one hat.',
    input: { hat: z.string().optional() },
    readOnly: true,
    run: async (s, a) => {
      const cards = await listCards(s.ctx, s.project(), { hatKey: a.hat })
      return cards.map(cardView)
    },
  }),
  tool({
    name: 'board_next',
    title: 'What is my next task',
    description:
      'The highest unblocked, unclaimed card in a ready column for this hat, or null. ' +
      'This is the call to start a work loop with. Defaults to the hat this session is wearing.',
    input: { hat: z.string().optional() },
    readOnly: true,
    run: async (s, a) => {
      const hat = a.hat ?? s.actor.hatKey
      if (!hat) throw badRequest('name a hat, or connect this session wearing one')
      const card = await nextCard(s.ctx, s.project(), hat)
      return card ? cardView(card) : null
    },
  }),
  tool({
    name: 'board_claim',
    title: 'Claim a card',
    description:
      'Atomic and fail-closed: if another actor claimed it first this refuses rather than ' +
      'both of you working it. Claim before you start, not after.',
    input: { cardId: z.string() },
    readOnly: false,
    run: async (s, a) => cardView(await claimCard(s.ctx, s.project(), s.actor, a.cardId)),
  }),
  tool({
    name: 'board_release',
    title: 'Release a card',
    description: 'Drop your claim and put the hat back to idle. Do this when you stop, even on failure.',
    input: { cardId: z.string() },
    readOnly: false,
    run: async (s, a) => cardView(await releaseCard(s.ctx, s.project(), s.actor, a.cardId)),
  }),
  tool({
    name: 'board_move_card',
    title: 'Move a card',
    description:
      'Move a card to a column. A column at its WIP limit refuses the move — that is the limit working.',
    input: { cardId: z.string(), column: z.string() },
    readOnly: false,
    run: async (s, a) => cardView(await moveCard(s.ctx, s.project(), s.actor, a.cardId, a.column)),
  }),
  tool({
    name: 'board_create_card',
    title: 'Create a card',
    description:
      'A card names the hat that does the work, the nodes it concerns, and a budget cap. ' +
      'Handoffs between hats are separate cards, not one long card.',
    input: {
      title: z.string(),
      hat: z.string(),
      body: z.string().optional(),
      column: z.string().optional(),
      refs: z.array(REF).optional(),
      budgetUsd: z.number().min(0).optional(),
    },
    readOnly: false,
    run: async (s, a) =>
      cardView(
        await createCard(s.ctx, s.project(), s.actor, {
          title: a.title,
          hatKey: a.hat,
          body: a.body,
          columnKey: a.column,
          refs: a.refs,
          budgetUsd: a.budgetUsd,
        }),
      ),
  }),
  tool({
    name: 'board_update_card',
    title: 'Update a card',
    description: 'Patch a card: title, body, owning hat, budget, reference bar or blockers.',
    input: {
      cardId: z.string(),
      title: z.string().optional(),
      body: z.string().optional(),
      hat: z.string().optional(),
      budgetUsd: z.number().min(0).optional(),
      refs: z.array(REF).optional(),
      blockedBy: z.array(z.string()).optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const patch: Record<string, unknown> = {}
      if (a.title !== undefined) patch.title = a.title
      if (a.body !== undefined) patch.body = a.body
      if (a.hat !== undefined) patch.hatKey = a.hat
      if (a.budgetUsd !== undefined) patch.budgetUsd = a.budgetUsd
      if (a.refs !== undefined) patch.refs = a.refs
      if (a.blockedBy !== undefined) patch.blockedBy = a.blockedBy
      return cardView(await updateCard(s.ctx, s.project(), s.actor, a.cardId, patch))
    },
  }),
]

// ---------------------------------------------------------------------------
// hats
// ---------------------------------------------------------------------------

const hatTools: ToolDef[] = [
  tool({
    name: 'hats_list',
    title: 'List hats',
    description:
      'Every role in this project with its enforced scope: which kinds it may write, which tools ' +
      'it may call, what it may spend. Read your own scope here rather than discovering it in a denial.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const hats = await listHats(s.ctx, s.project())
      return hats.map((h) => ({
        key: h.key,
        label: h.label,
        description: h.description,
        wearing: h.key === s.actor.hatKey,
        holderType: h.holderType,
        holderRef: h.holderRef,
        status: h.status,
        scope: h.scope,
        spentToday: h.spentToday,
      }))
    },
  }),
  tool({
    name: 'hats_crew',
    title: 'Who is doing what',
    description: 'The crew strip: each hat, who wears it, what card it is on, and what it has spent today.',
    input: {},
    readOnly: true,
    run: async (s) => crew(s.ctx, s.project()),
  }),
]

// ---------------------------------------------------------------------------
// art studio
// ---------------------------------------------------------------------------

const artTools: ToolDef[] = [
  tool({
    name: 'art_prompts',
    title: 'List prompts',
    description: 'Image prompts, optionally only those bound to one node.',
    input: { nodeRef: REF.optional() },
    readOnly: true,
    run: async (s, a) => {
      const prompts = await listPrompts(s.ctx, s.project(), a.nodeRef)
      return prompts.map((p) => ({
        id: p.id,
        title: p.title,
        nodeRef: p.nodeRef,
        styleRef: p.styleRef,
        composed: p.composed,
        status: p.status,
        updatedAt: p.updatedAt,
      }))
    },
  }),
  tool({
    name: 'art_create_prompt',
    title: 'Create a prompt',
    description:
      'A prompt is parts, not a string: a subject bound to a node and a style bound to a ' +
      'style-guide node. Give nodeRef and the subject is seeded from that node. Edit the style ' +
      'guide later and every prompt citing it recomposes.',
    input: {
      title: z.string(),
      nodeRef: REF.optional(),
      subject: z.string().optional(),
      styleRef: REF.optional(),
      shot: z.string().optional(),
      lighting: z.string().optional(),
      detail: z.string().optional(),
      negative: z.string().optional(),
    },
    readOnly: false,
    run: async (s, a) => createPrompt(s.ctx, s.project(), s.actor, a),
  }),
  tool({
    name: 'art_update_prompt',
    title: 'Update a prompt',
    description: 'Patch any part of a prompt. The composed string is rebuilt from the parts.',
    input: {
      id: z.string(),
      title: z.string().optional(),
      subject: z.string().optional(),
      styleRef: REF.optional(),
      shot: z.string().optional(),
      lighting: z.string().optional(),
      detail: z.string().optional(),
      negative: z.string().optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const { id, ...patch } = a
      return updatePrompt(s.ctx, s.project(), s.actor, id, patch)
    },
  }),
  tool({
    name: 'art_recompose_style',
    title: 'Recompose prompts for a style',
    description:
      'After editing a style-guide node, rebuild every prompt that cites it. Returns how many changed.',
    input: { styleRef: REF },
    readOnly: false,
    run: async (s, a) => ({
      recomposed: await recomposeForStyle(s.ctx, s.project(), a.styleRef),
    }),
  }),
]

/**
 * The whole agent-facing surface of Starframe, in one array.
 *
 * The MCP server maps over this; so does the in-process bridge the studio's
 * chat bar uses when it drives a provider API directly. Adding a tool here is
 * the only edit needed to reach every agent, which is the property that keeps
 * the two surfaces from drifting.
 */
export const TOOLS: ToolDef[] = [
  ...projectTools,
  ...graphTools,
  ...boardTools,
  ...hatTools,
  ...artTools,
]

export const TOOLS_BY_NAME: ReadonlyMap<string, ToolDef> = new Map(TOOLS.map((t) => [t.name, t]))

/** Duplicate names would silently shadow each other in `tools/list`. */
const seen = new Set<string>()
for (const t of TOOLS) {
  if (seen.has(t.name)) throw new Error(`duplicate MCP tool name "${t.name}"`)
  seen.add(t.name)
}
