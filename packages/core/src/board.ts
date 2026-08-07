import { newId, nowIso, type Card } from '@gamestack/db'
import { badRequest, conflict, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import type { Actor } from './scope.js'

const CLAIM_TTL_MS = 15 * 60 * 1000

export async function listColumns(ctx: Ctx, projectId: string) {
  return ctx.columns.find({ where: { projectId }, order: { position: 'ASC' } })
}

export async function listCards(ctx: Ctx, projectId: string, opts: { hatKey?: string } = {}) {
  const where: Record<string, unknown> = { projectId }
  if (opts.hatKey) where.hatKey = opts.hatKey
  return ctx.cards.find({ where, order: { position: 'ASC' } })
}

export async function createCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    title: string
    body?: string
    hatKey: string
    columnKey?: string
    refs?: string[]
    budgetUsd?: number
    gate?: Card['gate']
  },
): Promise<Card> {
  const title = input.title.trim()
  if (!title) throw badRequest('a card needs a title')

  const hat = await ctx.hats.findOneBy({ projectId, key: input.hatKey })
  if (!hat) throw badRequest(`unknown hat "${input.hatKey}"`)

  const columns = await listColumns(ctx, projectId)
  const first = columns[0]
  if (!first) throw badRequest('this project has no board columns')
  const columnKey = input.columnKey ?? first.key

  const last = await ctx.cards.findOne({
    where: { projectId },
    order: { number: 'DESC' },
  })
  const now = nowIso()

  const card = await ctx.cards.save(
    ctx.cards.create({
      id: newId('card'),
      projectId,
      number: (last?.number ?? 0) + 1,
      title,
      body: input.body ?? '',
      hatKey: input.hatKey,
      columnKey,
      position: Date.now(),
      refs: input.refs ?? [],
      gate: input.gate ?? { validators: [], accept: 'human' },
      budgetUsd: input.budgetUsd ?? 0,
      spentUsd: 0,
      blockedBy: [],
      claimedBy: null,
      claimedAt: null,
      createdByActor: actor.id,
      createdAt: now,
      updatedAt: now,
    }),
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'card.create',
    target: card.id,
    cardId: card.id,
    detail: { number: card.number, title, hat: input.hatKey },
  })
  return card
}

export async function moveCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  cardId: string,
  columnKey: string,
  position?: number,
): Promise<Card> {
  const card = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!card) throw notFound('card')

  const column = await ctx.columns.findOneBy({ projectId, key: columnKey })
  if (!column) throw badRequest(`unknown column "${columnKey}"`)

  if (column.wipLimit > 0) {
    const inColumn = await ctx.cards.countBy({ projectId, columnKey })
    if (card.columnKey !== columnKey && inColumn >= column.wipLimit) {
      throw conflict(`${column.label} is at its WIP limit of ${column.wipLimit}`, {
        column: columnKey,
        limit: column.wipLimit,
      })
    }
  }

  const from = card.columnKey
  card.columnKey = columnKey
  card.position = position ?? Date.now()
  card.updatedAt = nowIso()
  if (column.isDone) {
    card.claimedBy = null
    card.claimedAt = null
  }

  const saved = await ctx.cards.save(card)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'card.move',
    target: saved.id,
    cardId: saved.id,
    detail: { from, to: columnKey },
  })
  return saved
}

/**
 * The "what is my next task" call an agent actually makes.
 *
 * Ordering is a graph query over blockedBy rather than a scheduler, and the
 * result respects the hat: an agent is never offered work it could not legally
 * do, so a scope denial is a bug rather than a normal Tuesday.
 */
export async function nextCard(
  ctx: Ctx,
  projectId: string,
  hatKey: string,
): Promise<Card | null> {
  const readyColumns = (await listColumns(ctx, projectId)).filter((c) => c.isReady)
  if (readyColumns.length === 0) return null
  const readyKeys = new Set(readyColumns.map((c) => c.key))

  const cards = await ctx.cards.find({
    where: { projectId, hatKey },
    order: { position: 'ASC' },
  })

  const doneKeys = new Set(
    (await listColumns(ctx, projectId)).filter((c) => c.isDone).map((c) => c.key),
  )
  const byId = new Map(cards.map((c) => [c.id, c]))
  const allCards = await ctx.cards.findBy({ projectId })
  for (const c of allCards) byId.set(c.id, c)

  for (const card of cards) {
    if (!readyKeys.has(card.columnKey)) continue
    if (isClaimLive(card)) continue
    const blocked = card.blockedBy.some((id) => {
      const dep = byId.get(id)
      return dep ? !doneKeys.has(dep.columnKey) : false
    })
    if (!blocked) return card
  }
  return null
}

function isClaimLive(card: Card): boolean {
  if (!card.claimedBy || !card.claimedAt) return false
  return Date.now() - new Date(card.claimedAt).getTime() < CLAIM_TTL_MS
}

/**
 * Atomic, fail-closed claim. Two agents asking at once must not both get it.
 *
 * The conditional UPDATE is the lock: whoever's write reports one affected row
 * holds the card. A stale claim past its TTL is reclaimable, and the reclaim is
 * logged so a wedged agent is visible rather than merely quiet.
 */
export async function claimCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  cardId: string,
): Promise<Card> {
  const card = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!card) throw notFound('card')
  if (isClaimLive(card) && card.claimedBy !== actor.id) {
    throw conflict(`already claimed by ${card.claimedBy}`, { claimedBy: card.claimedBy })
  }

  const staleClaim = card.claimedBy
  const now = nowIso()
  const result = await ctx.cards
    .createQueryBuilder()
    .update()
    .set({ claimedBy: actor.id, claimedAt: now, updatedAt: now })
    .where('id = :id AND projectId = :projectId', { id: cardId, projectId })
    .andWhere(
      card.claimedBy === null ? 'claimedBy IS NULL' : 'claimedBy = :prev',
      card.claimedBy === null ? {} : { prev: card.claimedBy },
    )
    .execute()

  if (!result.affected) {
    throw conflict('another actor claimed this card first', { cardId })
  }

  // The hat now shows what it is working on. Without this the crew strip is
  // always empty, and "what is my fleet doing right now" — the reason the strip
  // exists — is unanswerable.
  await ctx.hats.update(
    { projectId, key: card.hatKey },
    { status: 'working', currentCardId: cardId, updatedAt: now },
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'card.claim',
    target: cardId,
    cardId,
    detail: staleClaim && staleClaim !== actor.id ? { reclaimedFrom: staleClaim } : {},
  })

  const claimed = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!claimed) throw notFound('card')
  return claimed
}

export async function releaseCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  cardId: string,
): Promise<Card> {
  const card = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!card) throw notFound('card')
  card.claimedBy = null
  card.claimedAt = null
  card.updatedAt = nowIso()
  const saved = await ctx.cards.save(card)

  // Only clear the hat if it was on THIS card. A hat that moved on already has
  // a newer current card, and clearing it here would blank a live one.
  await ctx.hats.update(
    { projectId, key: card.hatKey, currentCardId: cardId },
    { status: 'idle', currentCardId: null, updatedAt: card.updatedAt },
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'card.release',
    target: cardId,
    cardId,
  })
  return saved
}

export async function updateCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  cardId: string,
  patch: Partial<Pick<Card, 'title' | 'body' | 'hatKey' | 'budgetUsd' | 'refs' | 'blockedBy'>>,
): Promise<Card> {
  const card = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!card) throw notFound('card')
  Object.assign(card, patch)
  card.updatedAt = nowIso()
  const saved = await ctx.cards.save(card)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'card.update',
    target: cardId,
    cardId,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

export async function deleteCard(ctx: Ctx, projectId: string, cardId: string): Promise<void> {
  await ctx.cards.delete({ projectId, id: cardId })
}
