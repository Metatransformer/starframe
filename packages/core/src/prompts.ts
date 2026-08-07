import { newId, nowIso, type Prompt } from '@gamestack/db'
import { badRequest, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { getNode, stripLinks } from './graph.js'
import { assertCanWrite, type Actor } from './scope.js'

/**
 * Compose the parts into the string a generator receives.
 *
 * The reason the PARTS are stored and not just the result: a style guide is a
 * node, so editing it re-composes every prompt that referenced it. A prompt
 * manager that stores only the final text cannot do that, which is why they all
 * stop being useful in week three.
 */
export function composePrompt(parts: {
  subject: string
  style?: string
  shot?: string
  lighting?: string
  detail?: string
}): string {
  return [parts.subject, parts.shot, parts.lighting, parts.detail, parts.style]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p))
    .join(', ')
}

async function styleTextFor(ctx: Ctx, projectId: string, styleRef: string | null): Promise<string> {
  if (!styleRef) return ''
  try {
    const node = await getNode(ctx, projectId, styleRef)
    const fromField = typeof node.fields.directive === 'string' ? node.fields.directive : ''
    return stripLinks(fromField || node.body).trim().replace(/\s+/g, ' ').slice(0, 600)
  } catch {
    return ''
  }
}

export async function listPrompts(ctx: Ctx, projectId: string, nodeRef?: string) {
  const where: Record<string, unknown> = { projectId }
  if (nodeRef) where.nodeRef = nodeRef
  return ctx.prompts.find({ where, order: { updatedAt: 'DESC' }, take: 200 })
}

export async function getPrompt(ctx: Ctx, projectId: string, id: string): Promise<Prompt> {
  const prompt = await ctx.prompts.findOneBy({ projectId, id })
  if (!prompt) throw notFound('prompt')
  return prompt
}

export async function createPrompt(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    title: string
    nodeRef?: string | null
    subject?: string
    styleRef?: string | null
    shot?: string
    lighting?: string
    detail?: string
    negative?: string
    referenceRefs?: string[]
  },
): Promise<Prompt> {
  await assertCanWrite(ctx, projectId, actor, 'prompt')
  const title = input.title.trim()
  if (!title) throw badRequest('a prompt needs a title')

  // Seeding the subject from the node it depicts is the whole reason the art
  // studio lives next to the wiki instead of beside it in a separate tool.
  let subject = input.subject?.trim() ?? ''
  if (!subject && input.nodeRef) {
    const node = await getNode(ctx, projectId, input.nodeRef)
    const summary = node.body.split('\n').find((line) => line.trim().length > 0) ?? ''
    // Appearance, where a kind declares one, describes the thing. The opening
    // prose line is a fallback and is often about plot rather than looks.
    const appearance =
      typeof node.fields.appearance === 'string' ? node.fields.appearance : ''
    subject = stripLinks([node.title, appearance || summary].filter(Boolean).join(', '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400)
  }

  const style = await styleTextFor(ctx, projectId, input.styleRef ?? null)
  const now = nowIso()

  const prompt = await ctx.prompts.save(
    ctx.prompts.create({
      id: newId('prm'),
      projectId,
      nodeRef: input.nodeRef ?? null,
      title,
      subject,
      styleRef: input.styleRef ?? null,
      shot: input.shot ?? '',
      lighting: input.lighting ?? '',
      detail: input.detail ?? '',
      negative: input.negative ?? '',
      referenceRefs: input.referenceRefs ?? [],
      composed: composePrompt({
        subject,
        style,
        shot: input.shot,
        lighting: input.lighting,
        detail: input.detail,
      }),
      status: 'draft',
      provider: null,
      costUsd: 0,
      hatKey: actor.hatKey ?? 'art-director',
      createdAt: now,
      updatedAt: now,
    }),
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'prompt.create',
    target: prompt.id,
    cardId: actor.cardId,
    detail: { title, nodeRef: input.nodeRef ?? null },
  })
  return prompt
}

export async function updatePrompt(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  id: string,
  patch: Partial<
    Pick<
      Prompt,
      | 'title'
      | 'subject'
      | 'styleRef'
      | 'shot'
      | 'lighting'
      | 'detail'
      | 'negative'
      | 'referenceRefs'
      | 'nodeRef'
      | 'status'
    >
  >,
): Promise<Prompt> {
  await assertCanWrite(ctx, projectId, actor, 'prompt')
  const prompt = await getPrompt(ctx, projectId, id)
  Object.assign(prompt, patch)

  const style = await styleTextFor(ctx, projectId, prompt.styleRef)
  prompt.composed = composePrompt({
    subject: prompt.subject,
    style,
    shot: prompt.shot,
    lighting: prompt.lighting,
    detail: prompt.detail,
  })
  prompt.updatedAt = nowIso()

  const saved = await ctx.prompts.save(prompt)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    hatKey: actor.hatKey,
    action: 'prompt.update',
    target: id,
    cardId: actor.cardId,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

export async function deletePrompt(ctx: Ctx, projectId: string, id: string): Promise<void> {
  await ctx.prompts.delete({ projectId, id })
}

/**
 * Re-compose every prompt bound to a style guide. This is the payoff for storing
 * parts: change the art direction once, and every prompt that cited it updates.
 */
export async function recomposeForStyle(
  ctx: Ctx,
  projectId: string,
  styleRef: string,
): Promise<number> {
  const prompts = await ctx.prompts.findBy({ projectId, styleRef })
  const style = await styleTextFor(ctx, projectId, styleRef)
  for (const prompt of prompts) {
    prompt.composed = composePrompt({
      subject: prompt.subject,
      style,
      shot: prompt.shot,
      lighting: prompt.lighting,
      detail: prompt.detail,
    })
    prompt.updatedAt = nowIso()
  }
  if (prompts.length) await ctx.prompts.save(prompts)
  return prompts.length
}
