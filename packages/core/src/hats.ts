import { nowIso, type Hat, type HatStatus, type HolderType } from '@starframe/db'
import { notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import type { Actor } from './scope.js'

export async function listHats(ctx: Ctx, projectId: string): Promise<Hat[]> {
  return ctx.hats.find({ where: { projectId }, order: { position: 'ASC' } })
}

export async function getHat(ctx: Ctx, projectId: string, key: string): Promise<Hat> {
  const hat = await ctx.hats.findOneBy({ projectId, key })
  if (!hat) throw notFound(`hat "${key}"`)
  return hat
}

/**
 * Assign a hat to a person or an agent.
 *
 * This is the collaboration model as well as the automation model: inviting a
 * contractor is handing them a hat, and they get exactly the scope it carries.
 * Revoking is one field.
 */
export async function assignHat(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
  holder: { type: HolderType; ref: string | null },
): Promise<Hat> {
  const hat = await getHat(ctx, projectId, key)
  const previous = { type: hat.holderType, ref: hat.holderRef }
  hat.holderType = holder.type
  hat.holderRef = holder.ref
  if (holder.type === 'unassigned') {
    hat.status = 'idle'
    hat.currentCardId = null
  }
  hat.updatedAt = nowIso()
  const saved = await ctx.hats.save(hat)

  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: key,
    action: 'hat.assign',
    target: key,
    detail: { from: previous, to: holder },
  })
  return saved
}

/**
 * Take a hat off whoever is wearing it and put it on yourself, mid-card.
 *
 * No confirmation dialog. The whole promise of a control surface over an
 * agentic process is that the human can seize the wheel instantly; a modal
 * between you and that is a broken promise.
 */
export async function takeHat(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
): Promise<Hat> {
  const hat = await getHat(ctx, projectId, key)
  const from = { type: hat.holderType, ref: hat.holderRef }
  hat.holderType = 'human'
  hat.holderRef = actor.id.replace(/^human:/, '')
  hat.status = 'idle'
  hat.updatedAt = nowIso()
  const saved = await ctx.hats.save(hat)

  if (hat.currentCardId) {
    await ctx.cards.update(
      { projectId, id: hat.currentCardId },
      { claimedBy: null, claimedAt: null, updatedAt: nowIso() },
    )
  }

  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: key,
    action: 'hat.take',
    target: key,
    detail: { from, interruptedCard: hat.currentCardId },
  })
  return saved
}

export async function setHatStatus(
  ctx: Ctx,
  projectId: string,
  key: string,
  status: HatStatus,
  currentCardId: string | null = null,
): Promise<Hat> {
  const hat = await getHat(ctx, projectId, key)
  hat.status = status
  hat.currentCardId = currentCardId
  hat.updatedAt = nowIso()
  return ctx.hats.save(hat)
}

export async function updateHat(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  key: string,
  patch: Partial<Pick<Hat, 'label' | 'description' | 'brief' | 'scope' | 'enabled' | 'glyph'>>,
): Promise<Hat> {
  const hat = await getHat(ctx, projectId, key)
  Object.assign(hat, patch)
  hat.updatedAt = nowIso()
  const saved = await ctx.hats.save(hat)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: key,
    action: 'hat.update',
    target: key,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

/** The crew strip: who is wearing what, doing what, having spent what. */
export async function crew(ctx: Ctx, projectId: string) {
  const hats = await listHats(ctx, projectId)
  const cardIds = hats.map((h) => h.currentCardId).filter((id): id is string => Boolean(id))
  const cards = cardIds.length ? await ctx.cards.findByIds(cardIds) : []
  const byId = new Map(cards.map((c) => [c.id, c]))

  return hats.map((hat) => ({
    key: hat.key,
    label: hat.label,
    glyph: hat.glyph,
    holderType: hat.holderType,
    holderRef: hat.holderRef,
    status: hat.status,
    enabled: hat.enabled === 1,
    spentToday: hat.spentToday,
    dailyCap: hat.scope.spend.usdPerDay,
    card: hat.currentCardId
      ? {
          id: hat.currentCardId,
          number: byId.get(hat.currentCardId)?.number ?? null,
          title: byId.get(hat.currentCardId)?.title ?? null,
        }
      : null,
  }))
}
