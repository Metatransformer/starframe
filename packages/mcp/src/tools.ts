import { RepoFiles } from '@starframe/forge'
import {
  addLink,
  assertCanCall,
  assertCanWrite,
  assetUrl,
  claimCard,
  createCard,
  createObject,
  createPrompt,
  crew,
  deleteObject,
  listCards,
  listColumns,
  listObjects,
  listPrompts,
  listProjects,
  listRoles,
  listTypes,
  getProject,
  moveCard,
  nextCard,
  projectStats,
  queryObjects,
  recentActivity,
  recomposeForStyle,
  refContext,
  releaseCard,
  removeLink,
  search,
  updateCard,
  updateObject,
  updatePrompt,
  badRequest,
  type Actor,
  type Ctx,
} from '@starframe/core'
import { z } from 'zod'

/**
 * One MCP connection.
 *
 * A connection is bound to a role for its whole life, and the role is the
 * ceiling: every mutation below routes through the same `assertCanWrite` the
 * studio does, so an agent connected as `art-director` is structurally
 * incapable of editing combat systems. There is deliberately no tool that
 * changes the role — an agent that could widen its own scope has no scope.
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
   * The project every wiki tool needs. Named rather than defaulted, because a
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

  /**
   * The game repo on disk, or a refusal that says which of the two things is
   * missing — because "no repo" and "you may not touch it" have completely
   * different fixes and only one of them is about permissions.
   *
   * `capability` is checked against the role's `scope.call` before the path is
   * even resolved, so a read-only role never learns the repo's layout by
   * probing. Callers pass `code.read` or `code.write`.
   */
  async repo(capability: string): Promise<RepoFiles> {
    const projectId = this.project()
    await assertCanCall(this.ctx, projectId, this.actor, capability)
    const project = await getProject(this.ctx, projectId)
    if (!project.repoPath) {
      throw badRequest(
        'this project is not linked to a game repo — create a game from the picker, or link an existing repo on the Adoption surface',
      )
    }
    try {
      return new RepoFiles(project.repoPath)
    } catch (err) {
      throw badRequest(err instanceof Error ? err.message : String(err))
    }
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

const objectView = (o: {
  ref: string
  typeKey: string
  title: string
  body: string
  fields: Record<string, unknown>
  trust: string
  revision: number
  tombstoned: number
  updatedAt: string
}) => ({
  ref: o.ref,
  type: o.typeKey,
  title: o.title,
  body: o.body,
  fields: o.fields,
  trust: o.trust,
  revision: o.revision,
  tombstoned: o.tombstoned === 1,
  updatedAt: o.updatedAt,
})

const objectBrief = (o: { ref: string; typeKey: string; title: string; updatedAt: string }) => ({
  ref: o.ref,
  type: o.typeKey,
  title: o.title,
  updatedAt: o.updatedAt,
})

const cardView = (c: {
  id: string
  number: number
  title: string
  body: string
  roleKey: string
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
  role: c.roleKey,
  column: c.columnKey,
  refs: c.refs,
  budgetUsd: c.budgetUsd,
  spentUsd: c.spentUsd,
  blockedBy: c.blockedBy,
  claimedBy: c.claimedBy,
  gate: c.gate,
})

const REF = z
  .string()
  .describe(
    'An address in the one ref space. A page is `type:namespace/slug` — e.g. ' +
      'place:main/eastmarch. A card is `card:12`, an image `asset:<slug>`, a ' +
      'prompt `prompt:<slug>`, a type `type:<key>`, a role `role:<key>`.',
  )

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
      'Point this session at a project. Every later wiki, board and art call operates on it.',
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
      'Counts of pages, links, cards, prompts, types and roles, plus broken links and spend today. ' +
      'Read this before a large piece of work — broken links are the usual sign a generated wiki has rotted.',
    input: {},
    readOnly: true,
    run: async (s) => projectStats(s.ctx, s.project()),
  }),
  tool({
    name: 'project_activity',
    title: 'Recent activity',
    description:
      'The audit trail: who wrote what, in which role, and every scope denial. ' +
      'A run of `scope.denied` rows means a role is fighting its scope.',
    input: { limit: z.number().int().min(1).max(200).optional() },
    readOnly: true,
    run: async (s, a) => recentActivity(s.ctx, s.project(), a.limit ?? 40),
  }),
]

// ---------------------------------------------------------------------------
// wiki
// ---------------------------------------------------------------------------

const wikiTools: ToolDef[] = [
  tool({
    name: 'wiki_types',
    title: 'List types',
    description:
      'The types this project declares, with their fields, traits and page template. The kernel ' +
      'is genre-free: a type is project data, so read this before creating anything rather than ' +
      'assuming a schema. `traits` are the capabilities a type declares — that is what decides ' +
      'which surfaces show it, not its name.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const types = await listTypes(s.ctx, s.project())
      return types.map((t) => ({
        key: t.key,
        label: t.label,
        labelPlural: t.labelPlural,
        group: t.group,
        traits: t.traits,
        description: t.description,
        fields: t.fields,
        bodyTemplate: t.bodyTemplate,
      }))
    },
  }),
  tool({
    name: 'wiki_relations',
    title: 'List relations',
    description:
      'The declared link vocabulary: which relation may run from which type to which type, and ' +
      'what the reverse direction is called. A link whose relation is undeclared is refused, so ' +
      'check here before wiki_add_link.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const rows = await s.ctx.relations.find({ where: { projectId: s.project() } })
      return rows.map((r) => ({
        key: r.key,
        label: r.label,
        inverseLabel: r.inverseLabel,
        fromTypes: r.fromTypes,
        toTypes: r.toTypes,
        cardinality: r.cardinality,
      }))
    },
  }),
  tool({
    name: 'wiki_search',
    title: 'Search everything',
    description:
      'One search across every addressable thing — pages, cards, images, prompts, types and ' +
      'roles — ranked, newest first. Matches body text and field values, not just titles, so ' +
      '"eastmarch" finds the pages that talk about Eastmarch as well as the one called it. ' +
      'Narrow with `entities` when you only want one kind of result.',
    input: {
      q: z.string(),
      entities: z
        .array(z.enum(['object', 'card', 'asset', 'prompt', 'type', 'role']))
        .optional()
        .describe('restrict to these entity kinds'),
      types: z.array(z.string()).optional().describe('restrict object hits to these type keys'),
      limit: z.number().int().min(1).max(200).optional(),
    },
    readOnly: true,
    run: async (s, a) =>
      search(s.ctx, s.project(), a.q, {
        entities: a.entities,
        typeKeys: a.types,
        limit: a.limit ?? 20,
      }),
  }),
  tool({
    name: 'wiki_pages',
    title: 'List pages',
    description:
      'Pages by type and/or search text, newest first. Returns briefs, not bodies. Use ' +
      'wiki_search when you want to search across cards and art too.',
    input: {
      type: z.string().optional(),
      q: z.string().optional().describe('case-insensitive substring of title, body or fields'),
      limit: z.number().int().min(1).max(200).optional(),
    },
    readOnly: true,
    run: async (s, a) => {
      const objects = await listObjects(s.ctx, s.project(), {
        typeKey: a.type,
        q: a.q,
        limit: a.limit ?? 50,
      })
      return objects.map(objectBrief)
    },
  }),
  tool({
    name: 'wiki_page',
    title: 'Read a page in context',
    description:
      'The full page plus its outgoing and incoming links, its concept art, its prompts and any ' +
      'unresolved references. Incoming links are named from the reader\'s end — a place shows ' +
      '"residents", not "resides_in". Aliases resolve, so an old ref still finds the page. ' +
      'This is the read to make before an edit.',
    input: { ref: REF },
    readOnly: true,
    run: async (s, a) => {
      const c = await refContext(s.ctx, s.project(), a.ref)
      const naming = (relation: string, reverse: boolean) => {
        const v = c.vocabulary[relation]
        if (!v) return relation
        return reverse ? v.inverseLabel : v.label
      }
      return {
        page: c.object ? objectView(c.object) : null,
        resolved: {
          ref: c.resolved.ref,
          entity: c.resolved.entity,
          exists: c.resolved.exists,
          title: c.resolved.title,
          subtitle: c.resolved.subtitle,
          tombstoned: c.resolved.tombstoned,
        },
        outgoing: c.outgoing.map((o) => ({
          id: o.link.id,
          relation: o.link.relation,
          label: naming(o.link.relation, false),
          // `origin` is why a link exists: prose refs come back on the next
          // save, field links follow the field, authored links are yours.
          origin: o.link.origin,
          to: o.link.to,
          title: o.target.exists ? o.target.title : null,
          resolved: o.target.exists,
        })),
        incoming: c.incoming.map((i) => ({
          id: i.link.id,
          relation: i.link.relation,
          label: naming(i.link.relation, true),
          origin: i.link.origin,
          from: i.link.from,
          title: i.source.exists ? i.source.title : null,
        })),
        unresolved: c.unresolved,
        assets: c.assets.map((asset) => ({
          ref: `asset:${asset.slug}`,
          title: asset.title,
          category: asset.category,
          width: asset.width,
          height: asset.height,
          url: assetUrl(s.project(), asset.id),
        })),
        prompts: c.prompts.map((p) => ({ id: p.id, title: p.title, status: p.status })),
      }
    },
  }),
  tool({
    name: 'wiki_query',
    title: 'Query the wiki',
    description:
      'A declarative selector over pages and links — the relational read. Combine a type, a title ' +
      'substring, a field equality and a link constraint; every clause given must hold. ' +
      'Example: every character who resides_in place:main/eastmarch — ' +
      '{ type: "character", linkedTo: { relation: "resides_in", ref: "place:main/eastmarch" } }.',
    input: {
      type: z.string().optional(),
      titleContains: z.string().optional(),
      field: z
        .object({ key: z.string(), equals: z.union([z.string(), z.number(), z.boolean()]) })
        .optional()
        .describe('match a declared field exactly'),
      linkedTo: z
        .object({ relation: z.string().optional(), ref: REF })
        .optional()
        .describe('the page points AT this ref'),
      linkedFrom: z
        .object({ relation: z.string().optional(), ref: REF })
        .optional()
        .describe('this ref points AT the page'),
      includeTombstoned: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    readOnly: true,
    run: async (s, a) => {
      // The selector itself lives in core: the studio and the agent must not be
      // able to disagree about what a query means.
      const objects = await queryObjects(s.ctx, s.project(), {
        typeKey: a.type,
        titleContains: a.titleContains,
        field: a.field,
        linkedTo: a.linkedTo,
        linkedFrom: a.linkedFrom,
        includeTombstoned: a.includeTombstoned,
        limit: a.limit,
      })
      return { count: objects.length, pages: objects.map(objectBrief) }
    },
  }),
  tool({
    name: 'wiki_create_page',
    title: 'Create a page',
    description:
      'Create a page of a declared type. Refused unless the role you are wearing may write that ' +
      'type. The type\'s template seeds the body when you give none. `[[refs]]` in the body become ' +
      'real links on save, so link as you write — and a ref to a page that does not exist yet is ' +
      'allowed, it just reads as broken until someone writes it.',
    input: {
      type: z.string(),
      title: z.string(),
      body: z.string().optional(),
      fields: z.record(z.unknown()).optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const object = await createObject(s.ctx, s.project(), s.actor, {
        typeKey: a.type,
        title: a.title,
        body: a.body,
        fields: a.fields,
      })
      return objectView(object)
    },
  }),
  tool({
    name: 'wiki_update_page',
    title: 'Update a page',
    description:
      'Patch title, body or fields. Pass expectRevision (from wiki_page) and a concurrent change ' +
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
      const object = await updateObject(
        s.ctx,
        s.project(),
        s.actor,
        a.ref,
        { title: a.title, body: a.body, fields: a.fields },
        a.expectRevision,
      )
      return objectView(object)
    },
  }),
  tool({
    name: 'wiki_delete_page',
    title: 'Delete a page',
    description:
      'Refused by default when anything still links here. mode="tombstone" keeps the ref ' +
      'resolving and reports the backlink count, which is what you want when a link may be read later.',
    input: { ref: REF, mode: z.enum(['refuse', 'tombstone']).optional() },
    readOnly: false,
    run: async (s, a) => deleteObject(s.ctx, s.project(), s.actor, a.ref, a.mode ?? 'refuse'),
  }),
  tool({
    name: 'wiki_add_link',
    title: 'Add a link',
    description:
      'Assert from-relation-to. The relation must be declared and the types at both ends are ' +
      'checked, so this refuses rather than producing a link nobody can query. For a link you ' +
      'want visible in the prose, write `[[ref]]` in the body instead — that link maintains itself.',
    input: {
      from: REF,
      relation: z.string(),
      to: REF,
      attrs: z.record(z.unknown()).optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const link = await addLink(s.ctx, s.project(), s.actor, {
        from: a.from,
        relation: a.relation,
        to: a.to,
        attrs: a.attrs,
      })
      return { id: link.id, from: link.from, relation: link.relation, to: link.to }
    },
  }),
  tool({
    name: 'wiki_remove_link',
    title: 'Remove a link',
    description:
      'Delete one link by id. Links derived from `[[refs]]` in prose (origin "prose") come back on ' +
      'the next save of that page — remove the ref from the body instead. Same for "field" links: ' +
      'clear the field.',
    input: { linkId: z.string() },
    readOnly: false,
    run: async (s, a) => {
      await removeLink(s.ctx, s.project(), s.actor, a.linkId)
      return { removed: a.linkId }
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
    description: 'Every card, optionally filtered to one role.',
    input: { role: z.string().optional() },
    readOnly: true,
    run: async (s, a) => {
      const cards = await listCards(s.ctx, s.project(), { roleKey: a.role })
      return cards.map(cardView)
    },
  }),
  tool({
    name: 'board_next',
    title: 'What is my next task',
    description:
      'The highest unblocked, unclaimed card in a ready column for this role, or null. ' +
      'This is the call to start a work loop with. Defaults to the role this session is wearing.',
    input: { role: z.string().optional() },
    readOnly: true,
    run: async (s, a) => {
      const role = a.role ?? s.actor.roleKey
      if (!role) throw badRequest('name a role, or connect this session holding one')
      const card = await nextCard(s.ctx, s.project(), role)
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
    description:
      'Drop your claim and put the role back to idle. Do this when you stop, even on failure.',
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
      'A card names the role that does the work, the pages it concerns, and a budget cap. ' +
      'Handoffs between roles are separate cards, not one long card.',
    input: {
      title: z.string(),
      role: z.string(),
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
          roleKey: a.role,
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
    description: 'Patch a card: title, body, owning role, budget, reference bar or blockers.',
    input: {
      cardId: z.string(),
      title: z.string().optional(),
      body: z.string().optional(),
      role: z.string().optional(),
      budgetUsd: z.number().min(0).optional(),
      refs: z.array(REF).optional(),
      blockedBy: z.array(z.string()).optional(),
    },
    readOnly: false,
    run: async (s, a) => {
      const patch: Record<string, unknown> = {}
      if (a.title !== undefined) patch.title = a.title
      if (a.body !== undefined) patch.body = a.body
      if (a.role !== undefined) patch.roleKey = a.role
      if (a.budgetUsd !== undefined) patch.budgetUsd = a.budgetUsd
      if (a.refs !== undefined) patch.refs = a.refs
      if (a.blockedBy !== undefined) patch.blockedBy = a.blockedBy
      return cardView(await updateCard(s.ctx, s.project(), s.actor, a.cardId, patch))
    },
  }),
]

// ---------------------------------------------------------------------------
// roles
// ---------------------------------------------------------------------------

const roleTools: ToolDef[] = [
  tool({
    name: 'roles_list',
    title: 'List roles',
    description:
      'Every role in this project with its enforced scope: which types it may write, which tools ' +
      'it may call, what it may spend. `scope.write` is the only permission fact in the system — ' +
      'read your own scope here rather than discovering it in a denial.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const roles = await listRoles(s.ctx, s.project())
      return roles.map((r) => ({
        key: r.key,
        label: r.label,
        description: r.description,
        holding: r.key === s.actor.roleKey,
        holderType: r.holderType,
        holderRef: r.holderRef,
        status: r.status,
        scope: r.scope,
        spentToday: r.spentToday,
      }))
    },
  }),
  tool({
    name: 'roles_crew',
    title: 'Who is doing what',
    description:
      'The crew strip: each role, who holds it, what card it is on, and what it has spent today.',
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
    description: 'Image prompts, optionally only those bound to one page.',
    input: { objectRef: REF.optional() },
    readOnly: true,
    run: async (s, a) => {
      const prompts = await listPrompts(s.ctx, s.project(), a.objectRef)
      return prompts.map((p) => ({
        id: p.id,
        title: p.title,
        objectRef: p.objectRef,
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
      'A prompt is parts, not a string: a subject bound to a page and a style bound to a ' +
      'style-guide page. Give objectRef and the subject is seeded from that page. Edit the style ' +
      'guide later and every prompt citing it recomposes.',
    input: {
      title: z.string(),
      objectRef: REF.optional(),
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
      'After editing a style-guide page, rebuild every prompt that cites it. Returns how many changed.',
    input: { styleRef: REF },
    readOnly: false,
    run: async (s, a) => ({
      recomposed: await recomposeForStyle(s.ctx, s.project(), a.styleRef),
    }),
  }),
]

// ---------------------------------------------------------------------------
// code — the game repo on disk
// ---------------------------------------------------------------------------

/**
 * The tools that let an agent write the actual game.
 *
 * Every other tool on this list writes a database row, and TODOS.md is right
 * that this was a genuinely strong property: no prompt could widen it. These
 * tools spend that property, so they buy it back three ways, and all three are
 * mechanical rather than advisory:
 *
 * - PATH. `RepoFiles` resolves against the repo root's realpath and refuses
 *   anything outside it, refuses engine and VCS internals, refuses the baseline
 *   and the config that make the gate mean anything, and only writes known game
 *   file extensions. See packages/forge/src/files.ts — that module is the wall.
 * - ROLE (write). `assertCanWrite(… , 'code')` runs first, through exactly the
 *   same enforcement point every wiki write goes through. A role without `code`
 *   in its write list cannot touch a file, and finds out the same way it finds
 *   out it cannot write characters.
 * - ROLE (call). Reading is scoped separately from writing via `scope.call`, so
 *   a role can be given `code.read` and be structurally unable to change
 *   anything — which is what "let the story writer look at the code" should
 *   mean.
 *
 * `scope.call` holds CAPABILITY names, not tool names — the seeded roles carry
 * entries like `research` and `gen-image`. That is why enforcement here is
 * keyed on `code.read` / `code.write` rather than on `code_write`: keying it on
 * tool names would have denied `wiki_create_page` to every role on the board.
 */
const codeTools: ToolDef[] = [
  tool({
    name: 'code_tree',
    title: 'List the game files',
    description:
      'The game repo as a tree, excluding engine cache and version control. Call this before writing anything so you use the files that exist rather than inventing a parallel set.',
    input: {},
    readOnly: true,
    run: async (s) => {
      const files = await s.repo('code.read')
      return { root: files.root, tree: files.tree() }
    },
  }),
  tool({
    name: 'code_read',
    title: 'Read a game file',
    description: 'The full text of one file, by repo-relative path.',
    input: { path: z.string().describe('Repo-relative, e.g. scripts/player.gd') },
    readOnly: true,
    run: async (s, a) => {
      const files = await s.repo('code.read')
      return { path: a.path, content: files.read(a.path) }
    },
  }),
  tool({
    name: 'code_search',
    title: 'Search the game files',
    description: 'Plain substring search across the repo. Use it to find where something already lives.',
    input: {
      query: z.string().describe('Literal text. Not a regex.'),
      limit: z.number().int().min(1).max(200).optional(),
    },
    readOnly: true,
    run: async (s, a) => {
      const files = await s.repo('code.read')
      return { hits: files.search(a.query, a.limit ?? 60) }
    },
  }),
  tool({
    name: 'code_write',
    title: 'Write a game file',
    description:
      'Create or replace a file, whole. There is no partial-edit tool on purpose — read the file, decide, and write the version you want, so what lands is never the result of a patch that applied to the wrong line.',
    input: {
      path: z.string().describe('Repo-relative, e.g. scripts/player.gd'),
      content: z.string().describe('The complete new contents of the file.'),
    },
    readOnly: false,
    run: async (s, a) => {
      const files = await s.repo('code.write')
      // The same gate every wiki write passes. `code` is a pseudo-type: a role
      // grants it in `scope.write` exactly like it grants `character`.
      await assertCanWrite(s.ctx, s.project(), s.actor, 'code')
      return files.write(a.path, a.content)
    },
  }),
  tool({
    name: 'code_delete',
    title: 'Delete a game file',
    description: 'Remove one file. Directories are never deleted.',
    input: { path: z.string() },
    readOnly: false,
    run: async (s, a) => {
      const files = await s.repo('code.write')
      await assertCanWrite(s.ctx, s.project(), s.actor, 'code')
      return files.remove(a.path)
    },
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
  ...wikiTools,
  ...boardTools,
  ...roleTools,
  ...artTools,
  ...codeTools,
]

export const TOOLS_BY_NAME: ReadonlyMap<string, ToolDef> = new Map(TOOLS.map((t) => [t.name, t]))

/** Duplicate names would silently shadow each other in `tools/list`. */
const seen = new Set<string>()
for (const t of TOOLS) {
  if (seen.has(t.name)) throw new Error(`duplicate MCP tool name "${t.name}"`)
  seen.add(t.name)
}
