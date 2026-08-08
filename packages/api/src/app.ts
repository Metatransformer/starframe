import {
  StarframeError,
  SCHEMA_VERSION,
  TEMPLATES,
  TRAITS,
  addLink,
  assignRole,
  brokenLinks,
  claimCard,
  createAsset,
  createCard,
  createObject,
  createPrompt,
  createProject,
  createRelation,
  createType,
  crew,
  deleteAsset,
  deleteCard,
  deleteObject,
  deletePrompt,
  deleteProject,
  deleteType,
  getAsset,
  getProject,
  listAssets,
  listCards,
  linkRepo,
  listColumns,
  listObjects,
  listProjects,
  listPrompts,
  listRelations,
  listRoles,
  moveCard,
  nextCard,
  objectsByType,
  projectStats,
  readAssetBytes,
  recentActivity,
  recomposeForStyle,
  refContext,
  releaseCard,
  removeLink,
  renameType,
  resolveRefs,
  search,
  setCover,
  setModules,
  styleSources,
  takeRole,
  typesWithUsage,
  updateAsset,
  updateCard,
  updateObject,
  updatePrompt,
  updateRole,
  updateType,
  type Actor,
  type Ctx,
  type RefEntity,
} from '@starframe/core'
import { adoption } from '@starframe/cli/adoption'
import { FileDenied } from '@starframe/forge'
import express, { type NextFunction, type Request, type Response } from 'express'
import { agentRoutes } from './agents/routes.js'
import { gameRoutes } from './game.js'
import {
  corsFor,
  guard,
  securityConfigFromEnv,
  type SecurityConfig,
} from './security.js'

/**
 * Who is acting, taken from headers.
 *
 * The studio sends `human:<name>`; an agent sends `agent:<role>` plus the role
 * and card it is working under. Everything downstream enforces scope from this,
 * so there is deliberately no way to call a mutation without one.
 */
function actorFrom(req: Request): Actor {
  const id = String(req.header('x-starframe-actor') ?? 'human:local')
  const role = req.header('x-starframe-role')
  const card = req.header('x-starframe-card')
  return { id, roleKey: role ? String(role) : null, cardId: card ? String(card) : null }
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined

const list = (v: unknown): string[] | undefined =>
  typeof v === 'string' && v.length > 0 ? v.split(',').filter(Boolean) : undefined

export function createApp(
  ctx: Ctx,
  security: SecurityConfig = securityConfigFromEnv(),
): express.Express {
  const app = express()
  // Order matters: CORS answers the preflight, then the guard refuses anything
  // that got past it. A bare cors() here would reflect any origin, which is the
  // difference between "a local tool" and "a page on the internet can run
  // programs on your machine".
  app.use(corsFor(security))
  app.use(guard(security))

  // Image bytes arrive as a raw body rather than multipart. A browser can post
  // a File directly, an agent can post a Buffer, and neither the server nor the
  // client needs a form-encoding library to do it. Mounted before the JSON
  // parser so it claims `image/*` first.
  app.use('/api/projects/:pid/assets', express.raw({ type: 'image/*', limit: '13mb' }))
  app.use(express.json({ limit: '8mb' }))

  const r = express.Router()

  r.get('/health', async (_req, res) => {
    // The token ships here rather than in the page: the studio fetches health
    // before its first request, so a server restart is a reload, not a mystery.
    // Only an allowlisted origin can read this response.
    res.json({ ok: true, store: ctx.store, schemaVersion: SCHEMA_VERSION, token: security.token })
  })

  r.get('/templates', (_req, res) => {
    res.json(
      TEMPLATES.map((t) => ({
        key: t.key,
        label: t.label,
        description: t.description,
        types: t.types.length,
        roles: t.roles.map((role) => role.key),
        modules: t.modules,
      })),
    )
  })

  /** The trait vocabulary, so the schema editor can explain each one. */
  r.get('/traits', (_req, res) => {
    res.json(TRAITS)
  })

  // ---- projects -----------------------------------------------------------
  r.get('/projects', async (_req, res) => {
    res.json(await listProjects(ctx))
  })

  r.post('/projects', async (req, res) => {
    const project = await createProject(ctx, actorFrom(req), {
      name: String(req.body?.name ?? ''),
      template: str(req.body?.template),
      modules: Array.isArray(req.body?.modules) ? req.body.modules : undefined,
      engine: str(req.body?.engine) ?? null,
    })
    res.status(201).json(project)
  })

  r.get('/projects/:pid', async (req, res) => {
    res.json(await getProject(ctx, req.params.pid))
  })

  r.delete('/projects/:pid', async (req, res) => {
    await deleteProject(ctx, req.params.pid)
    res.status(204).end()
  })

  r.get('/projects/:pid/stats', async (req, res) => {
    res.json(await projectStats(ctx, req.params.pid))
  })

  r.patch('/projects/:pid/modules', async (req, res) => {
    res.json(await setModules(ctx, req.params.pid, actorFrom(req), req.body?.modules ?? []))
  })

  // ---- adoption -----------------------------------------------------------
  // Read straight off the linked repo's disk, every request. There is no cache
  // and no stored copy: `starframe.json` and the committed baseline are the
  // store of record, and a studio that answered from its own database would
  // eventually disagree with the gate that actually blocks the push.
  r.patch('/projects/:pid/repo', async (req, res) => {
    res.json(await linkRepo(ctx, req.params.pid, actorFrom(req), req.body?.path ?? null))
  })

  r.get('/projects/:pid/adoption', async (req, res) => {
    const project = await getProject(ctx, req.params.pid)
    if (!project.repoPath) {
      res.json({ linked: false, repoPath: null, adoption: null })
      return
    }
    // `null` adoption means linked-but-not-initialised, which is a different
    // state from not linked at all and gets a different call to action.
    res.json({ linked: true, repoPath: project.repoPath, adoption: adoption(project.repoPath) })
  })

  // ---- types (the schema) -------------------------------------------------
  r.get('/projects/:pid/types', async (req, res) => {
    res.json(await typesWithUsage(ctx, req.params.pid))
  })

  r.post('/projects/:pid/types', async (req, res) => {
    res.status(201).json(await createType(ctx, req.params.pid, actorFrom(req), req.body ?? {}))
  })

  r.patch('/projects/:pid/types/:key', async (req, res) => {
    res.json(await updateType(ctx, req.params.pid, actorFrom(req), req.params.key, req.body ?? {}))
  })

  /** Renaming rewrites every ref that pointed at the old key, in one transaction. */
  r.post('/projects/:pid/types/:key/rename', async (req, res) => {
    res.json(
      await renameType(
        ctx,
        req.params.pid,
        actorFrom(req),
        req.params.key,
        String(req.body?.key ?? ''),
      ),
    )
  })

  r.delete('/projects/:pid/types/:key', async (req, res) => {
    res.json(await deleteType(ctx, req.params.pid, actorFrom(req), req.params.key))
  })

  // ---- objects (the wiki) -------------------------------------------------
  r.get('/projects/:pid/objects', async (req, res) => {
    res.json(
      await listObjects(ctx, req.params.pid, {
        typeKey: str(req.query.type),
        q: str(req.query.q),
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      }),
    )
  })

  /** The wiki nav in one call: types with their pages, grouped. */
  r.get('/projects/:pid/tree', async (req, res) => {
    const types = await typesWithUsage(ctx, req.params.pid)
    const byType = await objectsByType(
      ctx,
      req.params.pid,
      types.map((t) => t.key),
    )
    res.json(
      types.map((type) => ({
        ...type,
        objects: (byType.get(type.key) ?? []).map((o) => ({
          ref: o.ref,
          title: o.title,
          coverAssetId: o.coverAssetId,
        })),
      })),
    )
  })

  r.post('/projects/:pid/objects', async (req, res) => {
    const object = await createObject(ctx, req.params.pid, actorFrom(req), {
      typeKey: String(req.body?.typeKey ?? ''),
      title: String(req.body?.title ?? ''),
      body: str(req.body?.body),
      fields: req.body?.fields ?? {},
    })
    res.status(201).json(object)
  })

  // Refs contain `:` and `/`, so they travel as a query param rather than a
  // path segment. Encoding them into the path works until a proxy normalizes it.
  r.get('/projects/:pid/object', async (req, res) => {
    res.json(await refContext(ctx, req.params.pid, String(req.query.ref)))
  })

  r.patch('/projects/:pid/object', async (req, res) => {
    const object = await updateObject(
      ctx,
      req.params.pid,
      actorFrom(req),
      String(req.query.ref),
      {
        title: str(req.body?.title),
        body: typeof req.body?.body === 'string' ? req.body.body : undefined,
        fields: req.body?.fields,
        coverAssetId: req.body?.coverAssetId,
      },
      req.body?.expectRevision,
    )
    res.json(object)
  })

  r.delete('/projects/:pid/object', async (req, res) => {
    res.json(
      await deleteObject(
        ctx,
        req.params.pid,
        actorFrom(req),
        String(req.query.ref),
        req.query.mode === 'tombstone' ? 'tombstone' : 'refuse',
      ),
    )
  })

  // ---- the address space --------------------------------------------------
  /** Resolve refs to titles, glyphs and thumbs. What every chip and preview calls. */
  r.post('/projects/:pid/refs/resolve', async (req, res) => {
    const refs = Array.isArray(req.body?.refs) ? req.body.refs.map(String) : []
    res.json(await resolveRefs(ctx, req.params.pid, refs))
  })

  r.get('/projects/:pid/search', async (req, res) => {
    res.json(
      await search(ctx, req.params.pid, String(req.query.q ?? ''), {
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        entities: list(req.query.entities) as RefEntity[] | undefined,
        typeKeys: list(req.query.types),
      }),
    )
  })

  r.get('/projects/:pid/relations', async (req, res) => {
    res.json(await listRelations(ctx, req.params.pid))
  })

  r.post('/projects/:pid/relations', async (req, res) => {
    res.status(201).json(await createRelation(ctx, req.params.pid, actorFrom(req), req.body))
  })

  r.get('/projects/:pid/links/broken', async (req, res) => {
    res.json(await brokenLinks(ctx, req.params.pid))
  })

  r.post('/projects/:pid/links', async (req, res) => {
    res.status(201).json(
      await addLink(ctx, req.params.pid, actorFrom(req), {
        from: String(req.body?.from ?? ''),
        relation: String(req.body?.relation ?? ''),
        to: String(req.body?.to ?? ''),
        attrs: req.body?.attrs ?? {},
      }),
    )
  })

  r.delete('/projects/:pid/links/:id', async (req, res) => {
    await removeLink(ctx, req.params.pid, actorFrom(req), req.params.id)
    res.status(204).end()
  })

  // ---- roles --------------------------------------------------------------
  r.get('/projects/:pid/roles', async (req, res) => {
    res.json(await listRoles(ctx, req.params.pid))
  })

  r.get('/projects/:pid/crew', async (req, res) => {
    res.json(await crew(ctx, req.params.pid))
  })

  r.patch('/projects/:pid/roles/:key', async (req, res) => {
    res.json(await updateRole(ctx, req.params.pid, actorFrom(req), req.params.key, req.body ?? {}))
  })

  r.post('/projects/:pid/roles/:key/assign', async (req, res) => {
    res.json(
      await assignRole(ctx, req.params.pid, actorFrom(req), req.params.key, {
        type: req.body?.type ?? 'unassigned',
        ref: req.body?.ref ?? null,
      }),
    )
  })

  r.post('/projects/:pid/roles/:key/take', async (req, res) => {
    res.json(await takeRole(ctx, req.params.pid, actorFrom(req), req.params.key))
  })

  // ---- board --------------------------------------------------------------
  r.get('/projects/:pid/board', async (req, res) => {
    const [columns, cards] = await Promise.all([
      listColumns(ctx, req.params.pid),
      listCards(ctx, req.params.pid, { roleKey: str(req.query.role) }),
    ])
    res.json({ columns, cards })
  })

  r.post('/projects/:pid/cards', async (req, res) => {
    res.status(201).json(
      await createCard(ctx, req.params.pid, actorFrom(req), {
        title: String(req.body?.title ?? ''),
        body: str(req.body?.body),
        roleKey: String(req.body?.roleKey ?? ''),
        columnKey: str(req.body?.columnKey),
        refs: req.body?.refs ?? [],
        budgetUsd: Number(req.body?.budgetUsd ?? 0),
        gate: req.body?.gate,
      }),
    )
  })

  r.patch('/projects/:pid/cards/:id', async (req, res) => {
    res.json(await updateCard(ctx, req.params.pid, actorFrom(req), req.params.id, req.body ?? {}))
  })

  r.post('/projects/:pid/cards/:id/move', async (req, res) => {
    res.json(
      await moveCard(
        ctx,
        req.params.pid,
        actorFrom(req),
        req.params.id,
        String(req.body?.columnKey ?? ''),
        req.body?.position,
      ),
    )
  })

  r.post('/projects/:pid/cards/:id/claim', async (req, res) => {
    res.json(await claimCard(ctx, req.params.pid, actorFrom(req), req.params.id))
  })

  r.post('/projects/:pid/cards/:id/release', async (req, res) => {
    res.json(await releaseCard(ctx, req.params.pid, actorFrom(req), req.params.id))
  })

  r.delete('/projects/:pid/cards/:id', async (req, res) => {
    await deleteCard(ctx, req.params.pid, req.params.id)
    res.status(204).end()
  })

  /** The call an agent actually makes: "what is my next task". */
  r.get('/projects/:pid/board/next', async (req, res) => {
    res.json(await nextCard(ctx, req.params.pid, String(req.query.role ?? '')))
  })

  // ---- art ----------------------------------------------------------------
  r.get('/projects/:pid/assets', async (req, res) => {
    res.json(
      await listAssets(ctx, req.params.pid, {
        objectRef: str(req.query.objectRef),
        promptId: str(req.query.promptId),
        unbound: req.query.unbound === '1',
      }),
    )
  })

  /**
   * Upload. The body is the image itself; everything else rides in headers or
   * the query string, because a raw body cannot also carry form fields.
   */
  r.post('/projects/:pid/assets', async (req, res) => {
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    const asset = await createAsset(ctx, req.params.pid, actorFrom(req), {
      title: String(req.query.title ?? 'Untitled'),
      data,
      mimeType: String(req.header('content-type') ?? '').split(';')[0]!.trim(),
      objectRef: str(req.query.objectRef) ?? null,
      promptId: str(req.query.promptId) ?? null,
      caption: str(req.query.caption),
      category: str(req.query.category) as never,
    })
    res.status(201).json(asset)
  })

  /**
   * The bytes. `nosniff` plus an explicit type is what stops a file that
   * somehow got past the upload allowlist from being interpreted as markup.
   */
  r.get('/projects/:pid/assets/:id/raw', async (req, res) => {
    const asset = await getAsset(ctx, req.params.pid, req.params.id)
    const bytes = await readAssetBytes(ctx, asset)
    res.setHeader('content-type', asset.mimeType ?? 'application/octet-stream')
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('cache-control', 'private, max-age=31536000, immutable')
    res.send(bytes)
  })

  r.patch('/projects/:pid/assets/:id', async (req, res) => {
    res.json(await updateAsset(ctx, req.params.pid, actorFrom(req), req.params.id, req.body ?? {}))
  })

  r.post('/projects/:pid/assets/:id/cover', async (req, res) => {
    res.json(await setCover(ctx, req.params.pid, actorFrom(req), req.params.id))
  })

  r.delete('/projects/:pid/assets/:id', async (req, res) => {
    res.json(await deleteAsset(ctx, req.params.pid, actorFrom(req), req.params.id))
  })

  r.get('/projects/:pid/prompts', async (req, res) => {
    res.json(await listPrompts(ctx, req.params.pid, str(req.query.objectRef)))
  })

  /** Which pages may act as a style — by trait, never by a hardcoded type key. */
  r.get('/projects/:pid/styles', async (req, res) => {
    res.json(await styleSources(ctx, req.params.pid))
  })

  r.post('/projects/:pid/prompts', async (req, res) => {
    res.status(201).json(await createPrompt(ctx, req.params.pid, actorFrom(req), req.body ?? {}))
  })

  r.patch('/projects/:pid/prompts/:id', async (req, res) => {
    res.json(
      await updatePrompt(ctx, req.params.pid, actorFrom(req), req.params.id, req.body ?? {}),
    )
  })

  r.delete('/projects/:pid/prompts/:id', async (req, res) => {
    await deletePrompt(ctx, req.params.pid, req.params.id)
    res.status(204).end()
  })

  r.post('/projects/:pid/prompts/recompose', async (req, res) => {
    const count = await recomposeForStyle(ctx, req.params.pid, String(req.body?.styleRef ?? ''))
    res.json({ recomposed: count })
  })

  // ---- audit --------------------------------------------------------------
  r.get('/projects/:pid/activity', async (req, res) => {
    res.json(await recentActivity(ctx, req.params.pid, Number(req.query.limit ?? 50)))
  })

  r.use(agentRoutes(ctx, actorFrom))
  r.use(gameRoutes(ctx, actorFrom))

  app.use('/api', r)

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof StarframeError) {
      res.status(err.status).json({ error: err.message, code: err.code, ...err.detail })
      return
    }
    // A refused path is a refusal, not a crash. Without this a request for a
    // file that does not exist — or one the containment rules turned away —
    // comes back 500 `internal`, which says "Starframe is broken" when the true
    // answer is "no, and here is why". The distinction matters most for the two
    // callers that cannot ask a human: the agent and the play iframe.
    if (err instanceof FileDenied) {
      res.status(403).json({ error: err.message, code: err.code })
      return
    }
    // Express's own body-size guard throws before any handler sees the request,
    // so the cap has to be translated here or a big drop reads as a crash.
    if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'that image is too large', code: 'too_large' })
      return
    }
    const message = err instanceof Error ? err.message : 'unknown error'
    console.error('[api]', err)
    res.status(500).json({ error: message, code: 'internal' })
  })

  return app
}
