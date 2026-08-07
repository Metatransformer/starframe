import type { Hat, HatScope } from '@starframe/db'
import { forbidden, type Ctx } from './context.js'
import { logActivity } from './activity.js'

/**
 * Who is acting. Every mutation takes one of these — there is no unattributed
 * write path, because an unattributed write path is the one agents find.
 */
export interface Actor {
  /** `human:nick` or `agent:art-director`. */
  id: string
  hatKey: string | null
  cardId: string | null
}

export const SYSTEM_ACTOR: Actor = { id: 'system', hatKey: null, cardId: null }

export function matchesPattern(patterns: string[], value: string): boolean {
  return patterns.some((p) => {
    if (p === '*') return true
    if (p.endsWith(':*')) return value === p.slice(0, -2) || value.startsWith(p.slice(0, -1))
    if (p.endsWith('*')) return value.startsWith(p.slice(0, -1))
    return p === value
  })
}

/**
 * The enforcement point.
 *
 * This is deliberately in the write path rather than in a prompt. An agent
 * wearing the art-director hat is structurally incapable of editing
 * `system:combat` — not discouraged from it, not audited for it afterwards.
 * A denial is recorded, because a hat repeatedly hitting its ceiling is a
 * signal that the scope is wrong, and you only see it if you log it.
 */
export async function assertCanWrite(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  kindKey: string,
): Promise<void> {
  // A human acting outside any hat is the project owner at the console.
  if (!actor.hatKey) return

  const hat = await ctx.hats.findOneBy({ projectId, key: actor.hatKey })
  if (!hat) throw forbidden(`unknown hat "${actor.hatKey}"`, { hat: actor.hatKey })

  if (!matchesPattern(hat.scope.write, kindKey)) {
    await logActivity(ctx, projectId, {
      actor: actor.id,
      hatKey: actor.hatKey,
      action: 'scope.denied',
      target: kindKey,
      cardId: actor.cardId,
      detail: { attempted: 'write', allowed: hat.scope.write },
    })
    throw forbidden(`the ${hat.label} hat may not write ${kindKey}`, {
      hat: hat.key,
      kind: kindKey,
      allowed: hat.scope.write,
    })
  }
}

export async function assertCanCall(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  tool: string,
): Promise<void> {
  if (!actor.hatKey) return
  const hat = await ctx.hats.findOneBy({ projectId, key: actor.hatKey })
  if (!hat) throw forbidden(`unknown hat "${actor.hatKey}"`)
  if (!matchesPattern(hat.scope.call, tool)) {
    await logActivity(ctx, projectId, {
      actor: actor.id,
      hatKey: actor.hatKey,
      action: 'scope.denied',
      target: tool,
      cardId: actor.cardId,
      detail: { attempted: 'call', allowed: hat.scope.call },
    })
    throw forbidden(`the ${hat.label} hat may not call ${tool}`, { tool, allowed: hat.scope.call })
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
): Promise<Hat | null> {
  if (!actor.hatKey) return null
  const hat = await ctx.hats.findOneBy({ projectId, key: actor.hatKey })
  if (!hat) throw forbidden(`unknown hat "${actor.hatKey}"`)

  if (hat.spentToday + estimateUsd > hat.scope.spend.usdPerDay) {
    throw forbidden(`the ${hat.label} hat has reached its daily budget`, {
      spentToday: hat.spentToday,
      cap: hat.scope.spend.usdPerDay,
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

  return hat
}

export const defaultScope = (write: string[], call: string[] = []): HatScope => ({
  read: ['*'],
  write,
  call,
  spend: { usdPerCard: 2, usdPerDay: 25 },
})
