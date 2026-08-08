import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { toast as sonner } from 'sonner'
import { ApiError } from './api.js'
import { Toaster } from '@/components/ui/sonner'

interface UiContextValue {
  toast: (message: string, kind?: 'info' | 'error') => void
  /** Run an async action and surface a failure instead of swallowing it. */
  attempt: <T>(fn: () => Promise<T>) => Promise<T | undefined>
}

const UiContext = createContext<UiContextValue | null>(null)

export function UiProvider({ children }: { children: ReactNode }) {
  const toast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    if (kind === 'error') sonner.error(message, { duration: 7000 })
    else sonner(message, { duration: 3000 })
  }, [])

  const attempt = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn()
      } catch (err) {
        // A scope denial is not a crash, it is the system working. It gets the
        // full sentence the server wrote, because "forbidden" teaches nothing.
        const message =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'something went wrong'
        sonner.error(message, { duration: 7000 })
        return undefined
      }
    },
    [],
  )

  const value = useMemo(() => ({ toast, attempt }), [toast, attempt])

  return (
    <UiContext.Provider value={value}>
      {children}
      {/*
        Cleared above BOTH the crew strip and the agent composer.

        The crew strip is the control a human reaches for when an agent
        misbehaves, and the composer is where they say so. Bottom-right at 56px
        covered the composer exactly: you press Build, the build succeeds, and
        the "Built in 5.1s" toast lands on the box you were about to type your
        next instruction into. Two toasts stacked and it took the whole thing.
        The offset is the composer's height plus the strip, in the one corner
        the studio actually uses.
      */}
      <Toaster position="bottom-right" closeButton offset={{ bottom: 132, right: 16 }} />
    </UiContext.Provider>
  )
}

export function useUi(): UiContextValue {
  const ctx = useContext(UiContext)
  if (!ctx) throw new Error('useUi outside UiProvider')
  return ctx
}

/**
 * `4.7.stable.official.5b4e0cb0f` → `4.7`.
 *
 * Godot's version string is a build identifier, and shown whole it is wide
 * enough to wrap a toolbar. The part anyone reads is the first two numbers; the
 * rest belongs in a `title`. Anything that does not look like a version passes
 * through untouched rather than being silently cut.
 */
export const shortVersion = (v: string): string => v.match(/^\d+\.\d+(\.\d+)?/)?.[0] ?? v

export function relativeTime(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime()
  const mins = Math.round(delta / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

/**
 * An empty state names the next action in BOTH the GUI and the CLI, because the
 * CLI is a peer rather than a lesser client, and this is the only place a new
 * user reliably reads.
 */
export function EmptyState({
  title,
  what,
  cli,
  action,
}: {
  title: string
  what: string
  cli?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border px-6 py-8">
      <h3>{title}</h3>
      <p className="m-0 max-w-[54ch] text-[13px] text-muted-foreground">{what}</p>
      {action}
      {cli && (
        <p className="m-0 text-xs text-subtle-foreground">
          or from the terminal:{' '}
          <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-foreground">
            {cli}
          </code>
        </p>
      )}
    </div>
  )
}

/**
 * The four statuses, one meaning each. The accent is never one of them — see
 * DESIGN.md → "The accent is never a status".
 *
 * A hat in `review` maps to --blocked, whose meaning is literally "waiting on a
 * human". The old palette painted review with the accent; under this system
 * that colour means "Starframe itself" and cannot also mean a machine state.
 */
const STATUS_COLOR: Record<string, string> = {
  pass: 'var(--pass)',
  done: 'var(--pass)',
  approved: 'var(--pass)',
  fail: 'var(--fail)',
  rejected: 'var(--fail)',
  error: 'var(--fail)',
  working: 'var(--working)',
  running: 'var(--working)',
  blocked: 'var(--blocked)',
  review: 'var(--blocked)',
}

/** Which statuses animate. Only one thing pulses: an agent actually running. */
const ANIMATED = new Set(['working', 'running'])

export function StatusDot({ status, title }: { status: string; title?: string }) {
  return (
    <span
      className="status-dot"
      data-status={ANIMATED.has(status) ? 'working' : status}
      style={{ background: STATUS_COLOR[status] ?? 'var(--subtle-foreground)' }}
      title={title ?? status}
    />
  )
}
