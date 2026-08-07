import { newId, nowIso, type Prompt } from '@gamestack/db'
import { badRequest, notFound, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { getObject } from './objects.js'
import { stripRefs, uniqueSlug } from './refs.js'
import { assertCanWrite, type Actor } from './scope.js'

/**
 * Compose the parts into the string a generator receives.
 *
 * The reason the PARTS are stored and not just the result: art direction lives
 * on an object, so editing that object re-composes every prompt that cited it.
 * A prompt manager that stores only the final text cannot do that, which is why
 * they all stop being useful in week three.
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

/**
 * Objects a prompt may bind to as its style.
 *
 * The old code asked `kindKey === 'style-guide'` — a hardcoded string that
 * quietly made the art module depend on the wiki's data. Now the art module
 * asks for a CAPABILITY, and any type whose author declares `style-source`
 * answers. Neither side names the other, which is what "modules connect through
 * declared types, never through imports" was supposed to mean.
 */
export async function styleSources(ctx: Ctx, projectId: string) {
  const types = await ctx.types.findBy({ projectId })
  const keys = types.filter((t) => t.traits.includes('style-source')).map((t) => t.key)
  if (keys.length === 0) return []
  const objects = await ctx.objects.find({ where: { projectId, tombstoned: 0 } })
  return objects
    .filter((o) => keys.includes(o.typeKey))
    .map((o) => ({ ref: o.ref, title: o.title, typeKey: o.typeKey }))
}

/**
 * Reduce a page body to the sentences a generator can use.
 *
 * A style guide's body starts life as its type's template — headings and empty
 * bullets. Collapsing that whitespace naively produced prompts ending in
 * `## Direction ## Do - ## Do not -`, which is scaffolding leaking into the
 * output. Dropping structural lines means an unwritten style guide contributes
 * nothing at all, which is the honest answer.
 */
function proseOnly(markdown: string): string {
  return markdown
    .split('\n')
    // Headings name the sections; they are not themselves direction. "Do not"
    // reaching a generator as a positive instruction is worse than useless.
    .filter((line) => !/^\s*#{1,6}\s/.test(line) && !/^\s*[-=_*]{3,}\s*$/.test(line))
    .map((line) => line.replace(/^\s*([-*+]\s+|>\s+|\d+\.\s+)/, '').trim())
    .filter((line) => line.length > 0)
    .join(', ')
    .replace(/\s+/g, ' ')
}

async function styleTextFor(ctx: Ctx, projectId: string, styleRef: string | null): Promise<string> {
  if (!styleRef) return ''
  try {
    const object = await getObject(ctx, projectId, styleRef)
    const directive = typeof object.fields.directive === 'string' ? object.fields.directive : ''
    return proseOnly(stripRefs(directive || object.body)).slice(0, 600)
  } catch {
    return ''
  }
}

export async function listPrompts(ctx: Ctx, projectId: string, objectRef?: string) {
  const where: Record<string, unknown> = { projectId }
  if (objectRef) where.objectRef = objectRef
  return ctx.prompts.find({ where, order: { updatedAt: 'DESC' }, take: 200 })
}

export async function getPrompt(ctx: Ctx, projectId: string, id: string): Promise<Prompt> {
  const byId = await ctx.prompts.findOneBy({ projectId, id })
  if (byId) return byId
  // Prompts are addressable as `prompt:<slug>`, so the slug resolves here too.
  const bySlug = await ctx.prompts.findOneBy({ projectId, slug: id })
  if (!bySlug) throw notFound('prompt')
  return bySlug
}

export async function createPrompt(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    title: string
    objectRef?: string | null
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

  // Seeding the subject from the page it depicts is the whole reason the art
  // studio lives next to the wiki instead of beside it in a separate tool.
  let subject = input.subject?.trim() ?? ''
  if (!subject && input.objectRef) {
    const object = await getObject(ctx, projectId, input.objectRef)
    // First real sentence, not the first non-empty line: on a page still
    // holding its type's template that line is a heading like "## Appearance".
    const summary = proseOnly(object.body).split(', ')[0] ?? ''
    // Appearance, where a type declares one, describes the thing. The opening
    // prose line is a fallback and is often about plot rather than looks.
    const appearance =
      typeof object.fields.appearance === 'string' ? object.fields.appearance : ''
    subject = stripRefs([object.title, appearance || summary].filter(Boolean).join(', '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400)
  }

  const style = await styleTextFor(ctx, projectId, input.styleRef ?? null)
  const taken = new Set((await ctx.prompts.findBy({ projectId })).map((p) => p.slug))
  const now = nowIso()

  const prompt = await ctx.prompts.save(
    ctx.prompts.create({
      id: newId('prm'),
      projectId,
      slug: uniqueSlug(title, taken, 'prompt'),
      objectRef: input.objectRef ?? null,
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
      roleKey: actor.roleKey ?? 'art-director',
      createdAt: now,
      updatedAt: now,
    }),
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'prompt.create',
    target: `prompt:${prompt.slug}`,
    cardId: actor.cardId,
    detail: { title, objectRef: input.objectRef ?? null },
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
      | 'objectRef'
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
    roleKey: actor.roleKey,
    action: 'prompt.update',
    target: `prompt:${saved.slug}`,
    cardId: actor.cardId,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

export async function deletePrompt(ctx: Ctx, projectId: string, id: string): Promise<void> {
  await ctx.prompts.delete({ projectId, id })
}

/**
 * Re-compose every prompt bound to a style source. This is the payoff for
 * storing parts: change the art direction once, and every prompt that cited it
 * updates.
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
