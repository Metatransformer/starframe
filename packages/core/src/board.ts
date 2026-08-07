import { newId, nowIso, type Card } from '@gamestack/db'
import { badRequest, conflict, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { normalizeRef, resolveRefs } from './refs.js'
import { syncProseLinks } from './objects.js'
import type { Actor } from './scope.js'

const CLAIM_TTL_MS = 15 * 60 * 1000

/** A card's address in the same space as everything else. */
export const cardRef = (card: Pick<Card, 'number'>): string => `card:${card.number}`

export async function listColumns(ctx: Ctx, projectId: string) {
  return ctx.columns.find({ where: { projectId }, order: { position: 'ASC' } })
}

export async function listCards(ctx: Ctx, projectId: string, opts: { roleKey?: string } = {}) {
  const where: Record<string, unknown> = { projectId }
  if (opts.roleKey) where.roleKey = opts.roleKey
  return ctx.cards.find({ where, order: { position: 'ASC' } })
}

export async function getCard(ctx: Ctx, projectId: string, idOrNumber: string): Promise<Card> {
  const asNumber = Number(idOrNumber.replace(/^#/, ''))
  const card = Number.isFinite(asNumber) && String(asNumber) === idOrNumber.replace(/^#/, '')
    ? await ctx.cards.findOneBy({ projectId, number: asNumber })
    : await ctx.cards.findOneBy({ projectId, id: idOrNumber })
  if (!card) throw notFound('card')
  return card
}

/**
 * Normalize and verify a card's reference bar.
 *
 * The bar is what "done looks like this" points at, so a ref that does not
 * resolve is worse than useless — it is a spec that reads as satisfied. Bad
 * refs are rejected at write time rather than rendered as dead chips later.
 */
async function checkRefs(ctx: Ctx, projectId: string, refs: string[]): Promise<string[]> {
  const normalized = [...new Set(refs.map(normalizeRef).filter(Boolean))]
  if (normalized.length === 0) return []
  const resolved = await resolveRefs(ctx, projectId, normalized)
  const missing = resolved.filter((r) => !r.exists).map((r) => r.ref)
  if (missing.length) {
    throw badRequest(`these references do not exist: ${missing.join(', ')}`, { missing })
  }
  return normalized
}

/**
 * Re-derive every link a card implies, from both its prose and its bar.
 *
 * The bar is a deliberate citation and the prose is an offhand mention, so they
 * get different relations and different origins. Both are derived on save,
 * which is why a page can ask "what work references me" without the board and
 * the wiki knowing anything about each other.
 */
async function syncCardLinks(ctx: Ctx, projectId: string, card: Card): Promise<void> {
  const ref = cardRef(card)
  await syncProseLinks(ctx, projectId, ref, `${card.title}\n${card.body}`)

  await ctx.links.delete({ projectId, from: ref, relation: 'references', origin: 'field' })
  if (card.refs.length === 0) return
  const now = nowIso()
  await ctx.links.save(
    card.refs.map((to) =>
      ctx.links.create({
        id: newId('link'),
        projectId,
        from: ref,
        relation: 'references',
        to,
        attrs: {},
        origin: 'field',
        createdAt: now,
      }),
    ),
  )
}

export async function createCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    title: string
    body?: string
    roleKey: string
    columnKey?: string
    refs?: string[]
    budgetUsd?: number
    gate?: Card['gate']
  },
): Promise<Card> {
  const title = input.title.trim()
  if (!title) throw badRequest('a card needs a title')

  const role = await ctx.roles.findOneBy({ projectId, key: input.roleKey })
  if (!role) throw badRequest(`unknown role "${input.roleKey}"`)

  const columns = await listColumns(ctx, projectId)
  const first = columns[0]
  if (!first) throw badRequest('this project has no board columns')
  const columnKey = input.columnKey ?? first.key

  const refs = await checkRefs(ctx, projectId, input.refs ?? [])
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
      roleKey: input.roleKey,
      columnKey,
      position: Date.now(),
      refs,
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

  await syncCardLinks(ctx, projectId, card)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'card.create',
    target: cardRef(card),
    cardId: card.id,
    detail: { number: card.number, title, role: input.roleKey },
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
    roleKey: actor.roleKey,
    action: 'card.move',
    target: cardRef(saved),
    cardId: saved.id,
    detail: { from, to: columnKey },
  })
  return saved
}

/**
 * The "what is my next task" call an agent actually makes.
 *
 * Ordering is a graph query over blockedBy rather than a scheduler, and the
 * result respects the role: an agent is never offered work it could not legally
 * do, so a scope denial is a bug rather than a normal Tuesday.
 */
export async function nextCard(
  ctx: Ctx,
  projectId: string,
  roleKey: string,
): Promise<Card | null> {
  const columns = await listColumns(ctx, projectId)
  const readyKeys = new Set(columns.filter((c) => c.isReady).map((c) => c.key))
  if (readyKeys.size === 0) return null
  const doneKeys = new Set(columns.filter((c) => c.isDone).map((c) => c.key))

  const allCards = await ctx.cards.find({ where: { projectId }, order: { position: 'ASC' } })
  const byId = new Map(allCards.map((c) => [c.id, c]))

  for (const card of allCards) {
    if (card.roleKey !== roleKey) continue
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

  // The role now shows what it is working on. Without this the crew strip is
  // always empty, and "what is my fleet doing right now" — the reason the strip
  // exists — is unanswerable.
  await ctx.roles.update(
    { projectId, key: card.roleKey },
    { status: 'working', currentCardId: cardId, updatedAt: now },
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'card.claim',
    target: cardRef(card),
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

  // Only clear the role if it was on THIS card. A role that moved on already
  // has a newer current card, and clearing it here would blank a live one.
  await ctx.roles.update(
    { projectId, key: card.roleKey, currentCardId: cardId },
    { status: 'idle', currentCardId: null, updatedAt: card.updatedAt },
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'card.release',
    target: cardRef(card),
    cardId,
  })
  return saved
}

export async function updateCard(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  cardId: string,
  patch: Partial<Pick<Card, 'title' | 'body' | 'roleKey' | 'budgetUsd' | 'refs' | 'blockedBy'>>,
): Promise<Card> {
  const card = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!card) throw notFound('card')
  if (patch.refs) patch.refs = await checkRefs(ctx, projectId, patch.refs)
  Object.assign(card, patch)
  card.updatedAt = nowIso()
  const saved = await ctx.cards.save(card)

  if (patch.body !== undefined || patch.title !== undefined || patch.refs !== undefined) {
    await syncCardLinks(ctx, projectId, saved)
  }

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'card.update',
    target: cardRef(saved),
    cardId,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

export async function deleteCard(ctx: Ctx, projectId: string, cardId: string): Promise<void> {
  const card = await ctx.cards.findOneBy({ projectId, id: cardId })
  if (!card) return
  const ref = cardRef(card)
  await ctx.cards.delete({ projectId, id: cardId })
  // Links FROM the card go with it. Links TO it are left alone deliberately:
  // they become broken refs, which is a visible, fixable state — silently
  // deleting other pages' citations is not.
  await ctx.links.delete({ projectId, from: ref })
}
