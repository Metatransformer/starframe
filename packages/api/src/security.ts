import { randomBytes } from 'node:crypto'
import type { NextFunction, Request, RequestHandler, Response } from 'express'

/**
 * The studio's API can spawn a local coding agent. That single fact changes
 * what this server is: before it, a stolen request wrote a wiki page; after it,
 * a stolen request runs a program on your machine, in your account.
 *
 * Three checks, each closing a different door. None is sufficient alone.
 *
 *   Host   — closes DNS rebinding. A page on evil.com that re-resolves to
 *            127.0.0.1 is SAME-ORIGIN from the browser's point of view, so it
 *            sends no Origin header and CORS never engages. The only thing that
 *            distinguishes it is the Host header it must send: `evil.com`.
 *   Origin — closes ordinary cross-site request forgery. Browsers attach Origin
 *            to every cross-site POST, and we refuse anything unrecognised.
 *   Token  — closes the gap left by the first two for non-browser callers on
 *            the same machine, and makes a replayed URL useless.
 *
 * A fourth control is not in this file and matters as much: the server binds to
 * the loopback interface, so nothing on the LAN can reach it at all.
 */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])

export interface SecurityConfig {
  /** Extra browser origins allowed to call the API, e.g. a Vite dev server. */
  origins: string[]
  /** Per-boot secret the studio must echo on every mutating call. */
  token: string
}

/** Fresh per boot: a token that outlives the process is a token in a log file. */
export const mintToken = (): string => randomBytes(32).toString('hex')

export function securityConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SecurityConfig {
  const extra = (env.STARFRAME_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  return {
    // The dev studio runs on 4316 and proxies /api here, so the browser's
    // Origin is always the Vite one and never this server's own.
    origins: [
      'http://localhost:4316',
      'http://127.0.0.1:4316',
      ...extra,
    ],
    token: env.STARFRAME_TOKEN?.trim() || mintToken(),
  }
}

const hostnameOf = (value: string): string => {
  const bare = value.replace(/^https?:\/\//, '')
  const withoutPath = bare.split('/')[0] ?? ''
  // IPv6 literals keep their brackets; everything else splits on the port colon.
  if (withoutPath.startsWith('[')) return withoutPath.slice(0, withoutPath.indexOf(']') + 1)
  return withoutPath.split(':')[0] ?? ''
}

export function isAllowedHost(host: string | undefined, config: SecurityConfig): boolean {
  if (!host) return false
  const name = hostnameOf(host)
  if (LOOPBACK.has(name)) return true
  return config.origins.some((o) => hostnameOf(o) === name)
}

export function isAllowedOrigin(origin: string | undefined, config: SecurityConfig): boolean {
  // Absent is the normal case: browsers omit Origin on same-origin GETs, and
  // the CLI omits it always. The Host check above is what covers that case.
  if (!origin) return true
  // An opaque origin — a sandboxed iframe or a data: URL. Never ours.
  if (origin === 'null') return false
  if (config.origins.includes(origin)) return true
  // Any loopback origin, on any port. In Electron and in a single-origin deploy
  // the SPA is served by THIS server, and a same-origin POST does send Origin —
  // on whatever port it happened to bind, which cannot be known when this
  // allowlist is built. Safe, because a foreign page cannot forge Origin, and a
  // rebound page (which sends none) is stopped by the Host check instead.
  return LOOPBACK.has(hostnameOf(origin))
}

/** Reads never mutate and never spawn, so they need no token. Everything else does. */
const needsToken = (req: Request): boolean =>
  req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS'

export function guard(config: SecurityConfig): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!isAllowedHost(req.headers.host, config)) {
      // Logged, because the alternative is a developer on a shifted port
      // staring at an unexplained 403 with no way to diagnose it. The response
      // itself stays terse.
      console.warn(`[api] refused Host "${req.headers.host ?? '(none)'}" — not a known host`)
      res.status(403).json({ error: 'refused', code: 'origin_refused' })
      return
    }

    const origin = req.headers.origin
    if (!isAllowedOrigin(origin, config)) {
      console.warn(`[api] refused Origin "${origin}" — add it to STARFRAME_ORIGINS if intended`)
      res.status(403).json({ error: 'refused', code: 'origin_refused' })
      return
    }

    if (needsToken(req)) {
      const sent = req.header('x-starframe-token')
      if (!sent) {
        res.status(401).json({
          error: 'this request needs the studio session token — reload the studio',
          code: 'token_missing',
        })
        return
      }
      if (sent !== config.token) {
        res.status(401).json({
          error: 'the studio session token is stale, usually because the server restarted — reload the studio',
          code: 'token_stale',
        })
        return
      }
    }

    next()
  }
}

/**
 * CORS restricted to the allowlist.
 *
 * The default `cors()` reflects any origin, which is what lets a page on
 * another site read this API's responses. With the allowlist in place, a
 * foreign page's fetch gets no `Access-Control-Allow-Origin` and the browser
 * refuses to hand it the body — including the body of `/health`, which is
 * where the session token lives.
 *
 * Deliberately STRICTER than `isAllowedOrigin`: that one lets any loopback
 * origin through, because a same-origin POST from the SPA this server itself
 * serves carries whichever port it bound. Reflecting the same set here would
 * let any other program listening on localhost read the session token, and
 * cross-origin READS are the thing this header governs.
 */
export function corsFor(config: SecurityConfig): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin
    if (origin && config.origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader(
        'Access-Control-Allow-Headers',
        'content-type, x-starframe-actor, x-starframe-hat, x-starframe-card, x-starframe-token',
      )
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
      res.setHeader('Access-Control-Max-Age', '600')
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  }
}
