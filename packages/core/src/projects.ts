import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { newId, nowIso, type Project } from '@starframe/db'
import { badRequest, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { brokenLinks } from './objects.js'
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
  input: { name: string; template?: string; modules?: string[]; engine?: string | null },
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
      engine: input.engine ?? null,
      createdAt: now,
      updatedAt: now,
    }),
  )

  await seedProject(ctx, project.id, template)
  await logActivity(ctx, project.id, {
    actor: actor.id,
    roleKey: null,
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
    roleKey: null,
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
    roleKey: null,
    action: 'project.repo',
    target: projectId,
    detail: { before, after: next },
  })
  return saved
}

export async function deleteProject(ctx: Ctx, projectId: string): Promise<void> {
  await ctx.ds.transaction(async (m) => {
    // Order matters only for readability here; nothing declares a real FK,
    // because a project delete that half-fails is worse than an orphan row.
    for (const table of [
      'activity',
      'assets',
      'prompts',
      'cards',
      'board_columns',
      'roles',
      'links',
      'objects',
      'relations',
      'types',
    ]) {
      await m.query(`DELETE FROM ${table} WHERE "projectId" = $1`.replace('$1', '?'), [projectId])
    }
    await m.query('DELETE FROM projects WHERE id = ?', [projectId])
  })
}

/** One screen that answers "is this project healthy". */
export async function projectStats(ctx: Ctx, projectId: string) {
  const [objects, links, cards, prompts, types, roles, assets] = await Promise.all([
    ctx.objects.countBy({ projectId, tombstoned: 0 }),
    ctx.links.countBy({ projectId }),
    ctx.cards.countBy({ projectId }),
    ctx.prompts.countBy({ projectId }),
    ctx.types.countBy({ projectId }),
    ctx.roles.countBy({ projectId }),
    ctx.assets.countBy({ projectId }),
  ])

  // A link pointing at nothing is the most common way a generated graph rots,
  // so it is on the front page rather than in a report nobody runs.
  const broken = (await brokenLinks(ctx, projectId)).length

  const spentToday = (await ctx.roles.find({ where: { projectId } })).reduce(
    (sum, r) => sum + r.spentToday,
    0,
  )

  return { objects, links, cards, prompts, types, roles, assets, brokenLinks: broken, spentToday }
}
