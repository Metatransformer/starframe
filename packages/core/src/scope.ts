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

/** UTC, so a laptop crossing a timezone does not hand itself a second budget. */
export const spendDay = (): string => new Date().toISOString().slice(0, 10)

/**
 * `spentToday` as of right now.
 *
 * A stale day means the counter belongs to a day that has ended, and a spent
 * cap from last Tuesday must not still be blocking work. Rolling over on read
 * keeps the cap daily without a scheduled job.
 */
const todaysSpend = (role: Role): number => (role.spentDate === spendDay() ? role.spentToday : 0)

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

  if (todaysSpend(role) + estimateUsd > role.scope.spend.usdPerDay) {
    throw forbidden(`the ${role.label} role has reached its daily budget`, {
      spentToday: todaysSpend(role),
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

/**
 * What this actor may still spend today, or null when nothing caps them.
 *
 * Needed because some runners cannot be metered from inside — a CLI child
 * spends against its own account and only reports afterwards. Handing it a
 * number up front is the only way the cap binds at all.
 */
export async function remainingBudget(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
): Promise<number | null> {
  if (!actor.roleKey) return null
  const role = await ctx.roles.findOneBy({ projectId, key: actor.roleKey })
  if (!role) return null

  let left = Math.max(0, role.scope.spend.usdPerDay - todaysSpend(role))
  if (actor.cardId) {
    const card = await ctx.cards.findOneBy({ projectId, id: actor.cardId })
    if (card && card.budgetUsd > 0) left = Math.min(left, Math.max(0, card.budgetUsd - card.spentUsd))
  }
  return left
}

/**
 * The other half of the cap: what was actually spent.
 *
 * `assertWithinBudget` is worthless on its own — a cap that is checked but never
 * incremented permits an unbounded number of runs, each individually under the
 * limit. This is called after a run completes, with the real cost.
 */
export async function recordSpend(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  usd: number,
): Promise<void> {
  if (usd <= 0) return

  if (actor.roleKey) {
    const role = await ctx.roles.findOneBy({ projectId, key: actor.roleKey })
    if (role) {
      await ctx.roles.update(
        { id: role.id },
        { spentToday: todaysSpend(role) + usd, spentDate: spendDay() },
      )
    }
  }

  if (actor.cardId) {
    const card = await ctx.cards.findOneBy({ projectId, id: actor.cardId })
    if (card) await ctx.cards.update({ id: card.id }, { spentUsd: card.spentUsd + usd })
  }
}

export const defaultScope = (write: string[], call: string[] = []): RoleScope => ({
  read: ['*'],
  write,
  call,
  spend: { usdPerCard: 2, usdPerDay: 25 },
})
