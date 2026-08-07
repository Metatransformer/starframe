import type { Role, RoleScope } from '@starframe/db'
import { forbidden, type Ctx } from './context.js'
import { logActivity } from './activity.js'

/**
 * Who is acting. Every mutation takes one of these — there is no unattributed
 * write path, because an unattributed write path is the one agents find.
 */
export interface Actor {
  /** `human:nick` or `agent:art-director`. */
  id: string
  roleKey: string | null
  cardId: string | null
}

export const SYSTEM_ACTOR: Actor = { id: 'system', roleKey: null, cardId: null }

export function matchesPattern(patterns: string[], value: string): boolean {
  return patterns.some((p) => {
    if (p === '*') return true
    if (p.endsWith(':*')) return value === p.slice(0, -2) || value.startsWith(p.slice(0, -1))
    if (p.endsWith('*')) return value.startsWith(p.slice(0, -1))
    return p === value
  })
}

/**
 * THE enforcement point, and the ONLY thing that decides who may write what.
 *
 * A type does not name the roles that own it. Two places describing one
 * permission is two places that can disagree, and the one the writer does not
 * read is the one that will be wrong — which is exactly the bug the old
 * `Kind.hat` field shipped: it read like a permission, enforced nothing, and
 * would have made every newly created type unwritable.
 *
 * A denial is recorded, because a role repeatedly hitting its ceiling is a
 * signal that the scope is wrong, and you only see it if you log it.
 */
export async function assertCanWrite(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  typeKey: string,
): Promise<void> {
  // A human acting outside any role is the project owner at the console.
  if (!actor.roleKey) return

  const role = await ctx.roles.findOneBy({ projectId, key: actor.roleKey })
  if (!role) throw forbidden(`unknown role "${actor.roleKey}"`, { role: actor.roleKey })

  if (!matchesPattern(role.scope.write, typeKey)) {
    await logActivity(ctx, projectId, {
      actor: actor.id,
      roleKey: actor.roleKey,
      action: 'scope.denied',
      target: typeKey,
      cardId: actor.cardId,
      detail: { attempted: 'write', allowed: role.scope.write },
    })
    throw forbidden(`the ${role.label} role may not write ${typeKey}`, {
      role: role.key,
      type: typeKey,
      allowed: role.scope.write,
    })
  }
}

export async function assertCanCall(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  tool: string,
): Promise<void> {
  if (!actor.roleKey) return
  const role = await ctx.roles.findOneBy({ projectId, key: actor.roleKey })
  if (!role) throw forbidden(`unknown role "${actor.roleKey}"`)
  if (!matchesPattern(role.scope.call, tool)) {
    await logActivity(ctx, projectId, {
      actor: actor.id,
      roleKey: actor.roleKey,
      action: 'scope.denied',
      target: tool,
      cardId: actor.cardId,
      detail: { attempted: 'call', allowed: role.scope.call },
    })
    throw forbidden(`the ${role.label} role may not call ${tool}`, {
      tool,
      allowed: role.scope.call,
    })
  }
}

/**
 * The budget cap. Checked BEFORE the spend, against both the card and the day,
 * because a runaway agent discovers its cap by hitting it.
 */
export async function assertWithinBudget(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  estimateUsd: number,
): Promise<Role | null> {
  if (!actor.roleKey) return null
  const role = await ctx.roles.findOneBy({ projectId, key: actor.roleKey })
  if (!role) throw forbidden(`unknown role "${actor.roleKey}"`)

  if (role.spentToday + estimateUsd > role.scope.spend.usdPerDay) {
    throw forbidden(`the ${role.label} role has reached its daily budget`, {
      spentToday: role.spentToday,
      cap: role.scope.spend.usdPerDay,
    })
  }

  if (actor.cardId) {
    const card = await ctx.cards.findOneBy({ projectId, id: actor.cardId })
    if (card && card.budgetUsd > 0 && card.spentUsd + estimateUsd > card.budgetUsd) {
      throw forbidden(`card #${card.number} has reached its budget`, {
        spentUsd: card.spentUsd,
        cap: card.budgetUsd,
      })
    }
  }

  return role
}

export const defaultScope = (write: string[], call: string[] = []): RoleScope => ({
  read: ['*'],
  write,
  call,
  spend: { usdPerCard: 2, usdPerDay: 25 },
})
