import {
  StarframeError,
  SCHEMA_VERSION,
  TEMPLATES,
  addEdge,
  claimCard,
  createCard,
  createNode,
  createPrompt,
  createProject,
  crew,
  deleteCard,
  deleteNode,
  deletePrompt,
  deleteProject,
  getProject,
  listCards,
  listColumns,
  listHats,
  listKinds,
  listNodes,
  linkRepo,
  listProjects,
  listPrompts,
  moveCard,
  nextCard,
  nodeContext,
  projectStats,
  recentActivity,
  recomposeForStyle,
  releaseCard,
  removeEdge,
  setModules,
  takeHat,
  updateCard,
  updateHat,
  updateNode,
  updatePrompt,
  assignHat,
  type Actor,
  type Ctx,
} from '@starframe/core'
import { adoption } from '@starframe/cli/adoption'
import cors from 'cors'
import express, { type NextFunction, type Request, type Response } from 'express'

/**
 * Who is acting, taken from headers.
 *
 * The studio sends `human:<name>`; an agent sends `agent:<hat>` plus the hat and
 * card it is working under. Everything downstream enforces scope from this, so
 * there is deliberately no way to call a mutation without one.
 */
function actorFrom(req: Request): Actor {
  const id = String(req.header('x-starframe-actor') ?? 'human:local')
  const hat = req.header('x-starframe-hat')
  const card = req.header('x-starframe-card')
  return { id, hatKey: hat ? String(hat) : null, cardId: card ? String(card) : null }
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined

export function createApp(ctx: Ctx): express.Express {
  const app = express()
  app.use(cors())
  app.use(express.json({ limit: '8mb' }))

  const r = express.Router()

  r.get('/health', async (_req, res) => {
    res.json({ ok: true, store: ctx.store, schemaVersion: SCHEMA_VERSION })
  })

  r.get('/templates', (_req, res) => {
    res.json(
      TEMPLATES.map((t) => ({
        key: t.key,
        label: t.label,
        description: t.description,
        kinds: t.kinds.length,
        hats: t.hats.map((h) => h.key),
        modules: t.modules,
      })),
    )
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
  // and no stored copy: `starframe.json` and the baseline are the store of
  // record, and a studio that answered from its own database would eventually
  // disagree with the gate that actually blocks the push.
  r.patch('/projects/:pid/repo', async (req, res) => {
    res.json(await linkRepo(ctx, req.params.pid, actorFrom(req), req.body?.path ?? null))
  })

  r.get('/projects/:pid/adoption', async (req, res) => {
    const project = await getProject(ctx, req.params.pid)
    if (!project.repoPath) {
      res.json({ linked: false, repoPath: null, adoption: null })
      return
    }
    // `null` here means linked-but-not-initialised, which is a different state
    // from not linked at all and gets a different call to action in the UI.
    res.json({ linked: true, repoPath: project.repoPath, adoption: adoption(project.repoPath) })
  })

  // ---- graph --------------------------------------------------------------
  r.get('/projects/:pid/kinds', async (req, res) => {
    res.json(await listKinds(ctx, req.params.pid))
  })

  r.get('/projects/:pid/nodes', async (req, res) => {
    res.json(
      await listNodes(ctx, req.params.pid, {
        kindKey: str(req.query.kind),
        q: str(req.query.q),
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      }),
    )
  })

  r.post('/projects/:pid/nodes', async (req, res) => {
    const node = await createNode(ctx, req.params.pid, actorFrom(req), {
      kindKey: String(req.body?.kindKey ?? ''),
      title: String(req.body?.title ?? ''),
      body: str(req.body?.body),
      fields: req.body?.fields ?? {},
    })
    res.status(201).json(node)
  })

  // Refs contain `:` and `/`, so they travel as a query param rather than a
  // path segment. Encoding them into the path works until a proxy normalizes it.
  r.get('/projects/:pid/node', async (req, res) => {
    res.json(await nodeContext(ctx, req.params.pid, String(req.query.ref)))
  })

  r.patch('/projects/:pid/node', async (req, res) => {
    const node = await updateNode(
      ctx,
      req.params.pid,
      actorFrom(req),
      String(req.query.ref),
      {
        title: str(req.body?.title),
        body: typeof req.body?.body === 'string' ? req.body.body : undefined,
        fields: req.body?.fields,
      },
      req.body?.expectRevision,
    )
    res.json(node)
  })

  r.delete('/projects/:pid/node', async (req, res) => {
    res.json(
      await deleteNode(
        ctx,
        req.params.pid,
        actorFrom(req),
        String(req.query.ref),
        req.query.mode === 'tombstone' ? 'tombstone' : 'refuse',
      ),
    )
  })

  r.get('/projects/:pid/predicates', async (req, res) => {
    res.json(await ctx.predicates.find({ where: { projectId: req.params.pid } }))
  })

  r.post('/projects/:pid/edges', async (req, res) => {
    res.status(201).json(
      await addEdge(ctx, req.params.pid, actorFrom(req), {
        subject: String(req.body?.subject ?? ''),
        predicate: String(req.body?.predicate ?? ''),
        object: String(req.body?.object ?? ''),
        attrs: req.body?.attrs ?? {},
      }),
    )
  })

  r.delete('/projects/:pid/edges/:id', async (req, res) => {
    await removeEdge(ctx, req.params.pid, req.params.id)
    res.status(204).end()
  })

  // ---- hats ---------------------------------------------------------------
  r.get('/projects/:pid/hats', async (req, res) => {
    res.json(await listHats(ctx, req.params.pid))
  })

  r.get('/projects/:pid/crew', async (req, res) => {
    res.json(await crew(ctx, req.params.pid))
  })

  r.patch('/projects/:pid/hats/:key', async (req, res) => {
    res.json(await updateHat(ctx, req.params.pid, actorFrom(req), req.params.key, req.body ?? {}))
  })

  r.post('/projects/:pid/hats/:key/assign', async (req, res) => {
    res.json(
      await assignHat(ctx, req.params.pid, actorFrom(req), req.params.key, {
        type: req.body?.type ?? 'unassigned',
        ref: req.body?.ref ?? null,
      }),
    )
  })

  r.post('/projects/:pid/hats/:key/take', async (req, res) => {
    res.json(await takeHat(ctx, req.params.pid, actorFrom(req), req.params.key))
  })

  // ---- board --------------------------------------------------------------
  r.get('/projects/:pid/board', async (req, res) => {
    const [columns, cards] = await Promise.all([
      listColumns(ctx, req.params.pid),
      listCards(ctx, req.params.pid, { hatKey: str(req.query.hat) }),
    ])
    res.json({ columns, cards })
  })

  r.post('/projects/:pid/cards', async (req, res) => {
    res.status(201).json(
      await createCard(ctx, req.params.pid, actorFrom(req), {
        title: String(req.body?.title ?? ''),
        body: str(req.body?.body),
        hatKey: String(req.body?.hatKey ?? ''),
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
    res.json(await nextCard(ctx, req.params.pid, String(req.query.hat ?? '')))
  })

  // ---- art studio ---------------------------------------------------------
  r.get('/projects/:pid/prompts', async (req, res) => {
    res.json(await listPrompts(ctx, req.params.pid, str(req.query.nodeRef)))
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

  app.use('/api', r)

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof StarframeError) {
      res.status(err.status).json({ error: err.message, code: err.code, ...err.detail })
      return
    }
    const message = err instanceof Error ? err.message : 'unknown error'
    console.error('[api]', err)
    res.status(500).json({ error: message, code: 'internal' })
  })

  return app
}
