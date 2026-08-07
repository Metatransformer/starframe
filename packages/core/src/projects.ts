import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { newId, nowIso, type Project } from '@starframe/db'
import { badRequest, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { getTemplate, seedProject } from './templates.js'
import { SYSTEM_ACTOR, type Actor } from './scope.js'

export const SCHEMA_VERSION = '0.1.0'

export async function listProjects(ctx: Ctx): Promise<Project[]> {
  return ctx.projects.find({ order: { updatedAt: 'DESC' } })
}

export async function getProject(ctx: Ctx, id: string): Promise<Project> {
  const project = await ctx.projects.findOneBy({ id })
  if (!project) throw notFound('project')
  return project
}

export async function createProject(
  ctx: Ctx,
  actor: Actor = SYSTEM_ACTOR,
  input: { name: string; template?: string; modules?: string[] },
): Promise<Project> {
  const name = input.name.trim()
  if (!name) throw badRequest('a project needs a name')

  const template = getTemplate(input.template ?? 'blank')
  const now = nowIso()

  const project = await ctx.projects.save(
    ctx.projects.create({
      id: newId('proj'),
      name,
      schemaVersion: SCHEMA_VERSION,
      modules: input.modules ?? template.modules,
      template: template.key,
      createdAt: now,
      updatedAt: now,
    }),
  )

  await seedProject(ctx, project.id, template)
  await logActivity(ctx, project.id, {
    actor: actor.id,
    hatKey: null,
    action: 'project.create',
    target: project.id,
    detail: { name, template: template.key, modules: project.modules },
  })
  return project
}

/**
 * Modules are take-it-or-leave-it. Turning the wiki off must not break the
 * board, which is why nothing outside a module may import it.
 */
export async function setModules(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  modules: string[],
): Promise<Project> {
  const project = await getProject(ctx, projectId)
  const before = project.modules
  project.modules = modules
  project.updatedAt = nowIso()
  const saved = await ctx.projects.save(project)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: null,
    action: 'project.modules',
    target: projectId,
    detail: { before, after: modules },
  })
  return saved
}

/**
 * Point this project at a game repo on disk.
 *
 * Validated here rather than at read time so the failure lands where a human is
 * looking: linking a path that has no `starframe.json` is a typo you fix in two
 * seconds now, and a mysteriously empty Adoption ladder next week.
 */
export async function linkRepo(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  path: string | null,
): Promise<Project> {
  const project = await getProject(ctx, projectId)
  const before = project.repoPath
  const next = path?.trim() || null
  if (next && !isAbsolute(next)) throw badRequest('the repo path must be absolute')
  if (next && !existsSync(next)) throw badRequest(`no such directory: ${next}`)

  project.repoPath = next
  project.updatedAt = nowIso()
  const saved = await ctx.projects.save(project)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: null,
    action: 'project.repo',
    target: projectId,
    detail: { before, after: next },
  })
  return saved
}

export async function deleteProject(ctx: Ctx, projectId: string): Promise<void> {
  await ctx.ds.transaction(async (m) => {
    for (const table of [
      'activity',
      'assets',
      'prompts',
      'cards',
      'board_columns',
      'hats',
      'edges',
      'nodes',
      'predicates',
      'kinds',
    ]) {
      await m.query(`DELETE FROM ${table} WHERE "projectId" = $1`.replace('$1', '?'), [projectId])
    }
    await m.query('DELETE FROM projects WHERE id = ?', [projectId])
  })
}

/** One screen that answers "is this project healthy". */
export async function projectStats(ctx: Ctx, projectId: string) {
  const [nodes, edges, cards, prompts, kinds, hats] = await Promise.all([
    ctx.nodes.countBy({ projectId, tombstoned: 0 }),
    ctx.edges.countBy({ projectId }),
    ctx.cards.countBy({ projectId }),
    ctx.prompts.countBy({ projectId }),
    ctx.kinds.countBy({ projectId }),
    ctx.hats.countBy({ projectId }),
  ])

  // A link pointing at nothing is the most common way a generated graph rots,
  // so it is on the front page rather than in a report nobody runs.
  const allEdges = await ctx.edges.findBy({ projectId })
  const known = new Set((await ctx.nodes.findBy({ projectId })).map((n) => n.ref))
  const broken = allEdges.filter((e) => !known.has(e.object)).length

  const spend = await ctx.hats.find({ where: { projectId } })
  const spentToday = spend.reduce((sum, h) => sum + h.spentToday, 0)

  return { nodes, edges, cards, prompts, kinds, hats, brokenLinks: broken, spentToday }
}
