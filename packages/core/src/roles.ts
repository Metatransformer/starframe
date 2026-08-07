import { nowIso, type HolderType, type Role, type RoleStatus } from '@gamestack/db'
import { notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import type { Actor } from './scope.js'

export async function listRoles(ctx: Ctx, projectId: string): Promise<Role[]> {
  return ctx.roles.find({ where: { projectId }, order: { position: 'ASC' } })
}

export async function getRole(ctx: Ctx, projectId: string, key: string): Promise<Role> {
  const role = await ctx.roles.findOneBy({ projectId, key })
  if (!role) throw notFound(`role "${key}"`)
  return role
}

/**
 * Assign a role to a person or an agent.
 *
 * This is the collaboration model as well as the automation model: inviting a
 * contractor is handing them a role, and they get exactly the scope it carries.
 * Revoking is one field.
 */
export async function assignRole(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
  holder: { type: HolderType; ref: string | null },
): Promise<Role> {
  const role = await getRole(ctx, projectId, key)
  const previous = { type: role.holderType, ref: role.holderRef }
  role.holderType = holder.type
  role.holderRef = holder.ref
  if (holder.type === 'unassigned') {
    role.status = 'idle'
    role.currentCardId = null
  }
  role.updatedAt = nowIso()
  const saved = await ctx.roles.save(role)

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: key,
    action: 'role.assign',
    target: `role:${key}`,
    detail: { from: previous, to: holder },
  })
  return saved
}

/**
 * Take a role off whoever holds it and give it to yourself, mid-card.
 *
 * No confirmation dialog. The whole promise of a control surface over an
 * agentic process is that the human can seize the wheel instantly; a modal
 * between you and that is a broken promise.
 */
export async function takeRole(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
): Promise<Role> {
  const role = await getRole(ctx, projectId, key)
  const from = { type: role.holderType, ref: role.holderRef }
  role.holderType = 'human'
  role.holderRef = actor.id.replace(/^human:/, '')
  role.status = 'idle'
  role.updatedAt = nowIso()
  const saved = await ctx.roles.save(role)

  if (role.currentCardId) {
    await ctx.cards.update(
      { projectId, id: role.currentCardId },
      { claimedBy: null, claimedAt: null, updatedAt: nowIso() },
    )
  }

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: key,
    action: 'role.take',
    target: `role:${key}`,
    detail: { from, interruptedCard: role.currentCardId },
  })
  return saved
}

export async function setRoleStatus(
  ctx: Ctx,
  projectId: string,
  key: string,
  status: RoleStatus,
  currentCardId: string | null = null,
): Promise<Role> {
  const role = await getRole(ctx, projectId, key)
  role.status = status
  role.currentCardId = currentCardId
  role.updatedAt = nowIso()
  return ctx.roles.save(role)
}

export async function updateRole(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
  patch: Partial<Pick<Role, 'label' | 'description' | 'brief' | 'scope' | 'enabled' | 'glyph'>>,
): Promise<Role> {
  const role = await getRole(ctx, projectId, key)
  Object.assign(role, patch)
  role.updatedAt = nowIso()
  const saved = await ctx.roles.save(role)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: key,
    action: 'role.update',
    target: `role:${key}`,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

/** The crew strip: who holds what, doing what, having spent what. */
export async function crew(ctx: Ctx, projectId: string) {
  const roles = await listRoles(ctx, projectId)
  const cardIds = roles.map((r) => r.currentCardId).filter((id): id is string => Boolean(id))
  const cards = cardIds.length
    ? await ctx.cards.find({ where: cardIds.map((id) => ({ projectId, id })) })
    : []
  const byId = new Map(cards.map((c) => [c.id, c]))

  return roles.map((role) => ({
    key: role.key,
    label: role.label,
    glyph: role.glyph,
    holderType: role.holderType,
    holderRef: role.holderRef,
    status: role.status,
    enabled: role.enabled === 1,
    spentToday: role.spentToday,
    dailyCap: role.scope.spend.usdPerDay,
    /** What this role may write — the one fact that decides access. */
    write: role.scope.write,
    card: role.currentCardId
      ? {
          id: role.currentCardId,
          number: byId.get(role.currentCardId)?.number ?? null,
          title: byId.get(role.currentCardId)?.title ?? null,
        }
      : null,
  }))
}
