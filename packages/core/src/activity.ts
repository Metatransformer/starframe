import { newId, nowIso } from '@gamestack/db'
import type { Ctx } from './context.js'

export interface ActivityInput {
  actor: string
  roleKey: string | null
  action: string
  target?: string | null
  cardId?: string | null
  detail?: Record<string, unknown>
  costUsd?: number
}

export async function logActivity(
  ctx: Ctx,
  projectId: string,
  input: ActivityInput,
): Promise<void> {
  await ctx.activity.save(
    ctx.activity.create({
      id: newId('act'),
      projectId,
      actor: input.actor,
      roleKey: input.roleKey,
      action: input.action,
      target: input.target ?? null,
      cardId: input.cardId ?? null,
      detail: input.detail ?? {},
      costUsd: input.costUsd ?? 0,
      createdAt: nowIso(),
    }),
  )
}

export async function recentActivity(ctx: Ctx, projectId: string, limit = 50) {
  return ctx.activity.find({
    where: { projectId },
    order: { createdAt: 'DESC' },
    take: limit,
  })
}
