import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { ApiError } from './api.js'

interface ToastState {
  message: string
  kind: 'info' | 'error'
}

interface UiContextValue {
  toast: (message: string, kind?: 'info' | 'error') => void
  /** Run an async action and surface a failure instead of swallowing it. */
  attempt: <T>(fn: () => Promise<T>) => Promise<T | undefined>
}

const UiContext = createContext<UiContextValue | null>(null)

export function UiProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ToastState | null>(null)

  const toast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setState({ message, kind })
    window.setTimeout(() => setState(null), kind === 'error' ? 7000 : 3000)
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
        setState({ message, kind: 'error' })
        window.setTimeout(() => setState(null), 7000)
        return undefined
      }
    },
    [],
  )

  const value = useMemo(() => ({ toast, attempt }), [toast, attempt])

  return (
    <UiContext.Provider value={value}>
      {children}
      {state && (
        <div className={`toast arrive ${state.kind === 'error' ? 'error' : ''}`} role="status">
          {state.message}
        </div>
      )}
    </UiContext.Provider>
  )
}

export function useUi(): UiContextValue {
  const ctx = useContext(UiContext)
  if (!ctx) throw new Error('useUi outside UiProvider')
  return ctx
}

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
    <div className="empty stack">
      <h3>{title}</h3>
      <p className="dim" style={{ margin: 0, maxWidth: '54ch' }}>
        {what}
      </p>
      {action}
      {cli && (
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          or from the terminal: <code>{cli}</code>
        </p>
      )}
    </div>
  )
}
