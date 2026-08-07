import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { newId, nowIso, type Asset, type AssetCategory } from '@gamestack/db'
import { badRequest, notFound, tooLarge, type Ctx } from './context.js'
import { logActivity } from './activity.js'
import { uniqueSlug } from './refs.js'
import { assertCanWrite, type Actor } from './scope.js'

/**
 * THE ART LAYER.
 *
 * The Asset entity shipped in v0.1 fully declared and completely unused: no
 * routes, no writes, no UI. The wiki could not show a picture, which for a
 * tool whose users are building games is close to the whole point.
 */

/**
 * SVG is deliberately absent. It is a script-execution vector, it would be
 * served from the app's own origin, and "concept art" never needs it.
 */
const ALLOWED: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const MAX_BYTES = 12 * 1024 * 1024

export const assetDir = (ctx: Ctx, projectId: string): string =>
  join(ctx.assetRoot, projectId)

/**
 * Resolve a stored path and prove it is inside the project's directory.
 *
 * The filename is server-generated so this should be unreachable, but a path
 * that is checked is worth more than a path that is merely believed: this is
 * the function that reads bytes off disk and hands them to a client.
 */
export function assetFilePath(ctx: Ctx, asset: Asset): string {
  const root = resolve(assetDir(ctx, asset.projectId))
  const full = resolve(root, asset.path)
  if (full !== root && !full.startsWith(root + sep)) {
    throw badRequest('asset path escapes the project directory', { id: asset.id })
  }
  return full
}

/**
 * Read width and height out of the file header.
 *
 * Hand-rolled rather than pulling an image library in: four container formats,
 * a handful of byte offsets each, and no dependency that has to be audited to
 * decode untrusted bytes. Dimensions are a layout nicety — if a format is not
 * recognised the answer is 0×0 and the UI falls back to intrinsic sizing,
 * which is a better failure than a parser with a CVE.
 */
export function readDimensions(buf: Buffer): { width: number; height: number } {
  try {
    // PNG: IHDR is always the first chunk.
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
    }
    // GIF87a / GIF89a: little-endian screen descriptor.
    if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
    }
    // WebP (VP8X / VP8L / VP8 ) — only the extended header is cheap to read.
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      if (buf.toString('ascii', 12, 16) === 'VP8X') {
        return {
          width: 1 + (buf.readUIntLE(24, 3) & 0xffffff),
          height: 1 + (buf.readUIntLE(27, 3) & 0xffffff),
        }
      }
    }
    // JPEG: walk the segment chain to the first start-of-frame.
    if (buf.length > 4 && buf.readUInt16BE(0) === 0xffd8) {
      let offset = 2
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset += 1
          continue
        }
        const marker = buf[offset + 1]!
        const length = buf.readUInt16BE(offset + 2)
        // SOF0..SOF15, excluding the DHT/DAC/DNL markers interleaved in range.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) }
        }
        offset += 2 + length
      }
    }
  } catch {
    // A malformed header is not an upload failure. It is a picture we cannot
    // measure, and the browser will measure it for us.
  }
  return { width: 0, height: 0 }
}

export async function listAssets(
  ctx: Ctx,
  projectId: string,
  opts: { objectRef?: string; promptId?: string; unbound?: boolean } = {},
): Promise<Asset[]> {
  const where: Record<string, unknown> = { projectId }
  if (opts.objectRef) where.objectRef = opts.objectRef
  if (opts.promptId) where.promptId = opts.promptId
  if (opts.unbound) where.objectRef = null
  return ctx.assets.find({ where, order: { position: 'ASC', createdAt: 'DESC' } })
}

export async function getAsset(ctx: Ctx, projectId: string, id: string): Promise<Asset> {
  const asset = await ctx.assets.findOneBy({ projectId, id })
  if (!asset) throw notFound('asset')
  return asset
}

export async function readAssetBytes(ctx: Ctx, asset: Asset): Promise<Buffer> {
  return readFile(assetFilePath(ctx, asset))
}

export async function createAsset(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  input: {
    title: string
    data: Buffer
    mimeType: string
    objectRef?: string | null
    promptId?: string | null
    caption?: string
    category?: AssetCategory
  },
): Promise<Asset> {
  // The scope check runs against the `asset` type key, so a role that may not
  // touch art cannot smuggle bytes in through the wiki's drag-and-drop.
  await assertCanWrite(ctx, projectId, actor, 'asset')

  const ext = ALLOWED[input.mimeType]
  if (!ext) {
    throw badRequest(`${input.mimeType} is not an image type this accepts`, {
      accepted: Object.keys(ALLOWED),
    })
  }
  if (input.data.length === 0) throw badRequest('that file is empty')
  if (input.data.length > MAX_BYTES) {
    throw tooLarge(`images are capped at ${MAX_BYTES / 1024 / 1024} MB`, {
      bytes: input.data.length,
      cap: MAX_BYTES,
    })
  }

  const id = newId('asset')
  const title = input.title.trim() || 'Untitled'
  const taken = new Set((await ctx.assets.findBy({ projectId })).map((a) => a.slug))
  const slug = uniqueSlug(title, taken, 'image')

  // The filename is the id, never the title. A title of `../../../etc/passwd`
  // is then just an awkward title rather than a filesystem write.
  const filename = `${id}.${ext}`
  await mkdir(assetDir(ctx, projectId), { recursive: true })
  await writeFile(join(assetDir(ctx, projectId), filename), input.data)

  const { width, height } = readDimensions(input.data)
  const siblings = input.objectRef
    ? await ctx.assets.countBy({ projectId, objectRef: input.objectRef })
    : 0
  const now = nowIso()

  const asset = await ctx.assets.save(
    ctx.assets.create({
      id,
      projectId,
      slug,
      objectRef: input.objectRef ?? null,
      title,
      caption: input.caption ?? '',
      category: input.category ?? 'concept',
      path: filename,
      mimeType: input.mimeType,
      bytes: input.data.length,
      width,
      height,
      position: siblings,
      promptId: input.promptId ?? null,
      trust: actor.id.startsWith('agent:') ? 'generated' : 'authored',
      provenance: {
        actor: actor.id,
        roleKey: actor.roleKey,
        promptId: input.promptId ?? null,
        provider: null,
        model: null,
        plugin: null,
        pluginVersion: null,
        costUsd: 0,
        createdAt: now,
      },
      createdAt: now,
    }),
  )

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'asset.create',
    target: `asset:${slug}`,
    cardId: actor.cardId,
    detail: { title, bytes: asset.bytes, objectRef: asset.objectRef },
  })
  return asset
}

export async function updateAsset(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  id: string,
  patch: {
    title?: string
    caption?: string
    objectRef?: string | null
    category?: AssetCategory
    position?: number
  },
): Promise<Asset> {
  await assertCanWrite(ctx, projectId, actor, 'asset')
  const asset = await getAsset(ctx, projectId, id)

  if (patch.title !== undefined) asset.title = patch.title.trim() || asset.title
  if (patch.caption !== undefined) asset.caption = patch.caption
  if (patch.category !== undefined) asset.category = patch.category
  if (patch.position !== undefined) asset.position = patch.position
  if (patch.objectRef !== undefined) {
    // Binding art to a page it depicts is the link that makes the art studio
    // and the wiki one tool rather than two.
    if (patch.objectRef) await ctx.objects.findOneByOrFail({ projectId, ref: patch.objectRef })
    asset.objectRef = patch.objectRef
  }

  const saved = await ctx.assets.save(asset)
  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'asset.update',
    target: `asset:${asset.slug}`,
    cardId: actor.cardId,
    detail: { fields: Object.keys(patch) },
  })
  return saved
}

/** Make this the picture an object shows everywhere it is referenced. */
export async function setCover(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  id: string,
): Promise<Asset> {
  const asset = await getAsset(ctx, projectId, id)
  if (!asset.objectRef) throw badRequest('this image is not attached to a page yet')
  const object = await ctx.objects.findOneBy({ projectId, ref: asset.objectRef })
  if (!object) throw notFound(`object "${asset.objectRef}"`)
  await assertCanWrite(ctx, projectId, actor, object.typeKey)

  object.coverAssetId = asset.id
  object.updatedAt = nowIso()
  await ctx.objects.save(object)

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'asset.cover',
    target: object.ref,
    cardId: actor.cardId,
    detail: { asset: asset.slug },
  })
  return asset
}

export async function deleteAsset(
  ctx: Ctx,
  projectId: string,
  actor: Actor,
  id: string,
): Promise<{ deleted: true }> {
  await assertCanWrite(ctx, projectId, actor, 'asset')
  const asset = await getAsset(ctx, projectId, id)

  // The row goes first. An orphaned file wastes disk; an orphaned row is a
  // broken picture on someone's page, and only one of those is visible.
  await ctx.assets.delete({ projectId, id })
  await ctx.objects.update({ projectId, coverAssetId: id }, { coverAssetId: null })
  try {
    await unlink(assetFilePath(ctx, asset))
  } catch {
    // Already gone. Nothing to do and nothing worth failing the request over.
  }

  await logActivity(ctx, projectId, {
    actor: actor.id,
    roleKey: actor.roleKey,
    action: 'asset.delete',
    target: `asset:${asset.slug}`,
    cardId: actor.cardId,
  })
  return { deleted: true }
}
