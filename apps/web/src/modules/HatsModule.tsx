import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type Activity } from '../lib/api.js'
import { relativeTime, useUi } from '../lib/ui.js'

const MODELS = ['claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5']

/**
 * Crew and scopes.
 *
 * This screen is the answer to "what are my agents allowed to do, and what have
 * they been doing". Both halves matter: a permission model you cannot read is a
 * permission model nobody trusts enough to leave running.
 */
export function HatsModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [activity, setActivity] = useState<Activity[]>([])

  const load = useCallback(
    () => void attempt(async () => setActivity(await api.activity(pid, 40))),
    [pid, attempt],
  )
  useEffect(load, [load])

  const assign = async (key: string, type: string, ref: string | null) => {
    const hat = await attempt(() => api.assignHat(pid, key, type, ref))
    if (hat) {
      toast(
        type === 'unassigned'
          ? `${hat.label} is unassigned`
          : `${hat.label} → ${ref ?? type}`,
      )
      data.reload()
      load()
    }
  }

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Crew &amp; scopes</h1>
      <p className="dim" style={{ marginTop: 0, maxWidth: '72ch' }}>
        A hat is a role, worn by a person or an agent. Its scope is enforced in the write
        path, not in a prompt — an agent wearing a hat is structurally incapable of writing
        outside it. Handing a contractor a hat is the same mechanism as assigning an agent.
      </p>

      <div style={{ display: 'grid', gap: 12 }}>
        {data.hats.map((hat) => (
          <div className="panel" key={hat.key}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ fontSize: 20, width: 28 }}>{hat.glyph}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row">
                  <strong>{hat.label}</strong>
                  <span className={`dot ${hat.status}`} />
                  <span className="mono muted">{hat.status}</span>
                </div>
                <div className="dim" style={{ fontSize: 12.5 }}>
                  {hat.description}
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  <span className="kicker" style={{ marginRight: 4 }}>
                    may write
                  </span>
                  {hat.scope.write.map((w) => (
                    <span className="tag" key={w}>
                      {w}
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
                  <span className="kicker" style={{ marginRight: 4 }}>
                    may call
                  </span>
                  {hat.scope.call.map((c) => (
                    <span className="tag" key={c}>
                      {c}
                    </span>
                  ))}
                </div>
              </div>

              <div className="stack" style={{ width: 250, gap: 6 }}>
                <div className="field">
                  <label>Worn by</label>
                  <select
                    value={
                      hat.holderType === 'agent'
                        ? `agent:${hat.holderRef ?? MODELS[0]}`
                        : hat.holderType === 'human'
                          ? 'human'
                          : 'unassigned'
                    }
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === 'unassigned') void assign(hat.key, 'unassigned', null)
                      else if (v === 'human') void assign(hat.key, 'human', 'local')
                      else void assign(hat.key, 'agent', v.replace('agent:', ''))
                    }}
                  >
                    <option value="unassigned">— unassigned —</option>
                    <option value="human">You</option>
                    {MODELS.map((m) => (
                      <option key={m} value={`agent:${m}`}>
                        agent · {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mono muted" style={{ fontSize: 11 }}>
                  ${hat.spentToday.toFixed(2)} / ${hat.scope.spend.usdPerDay.toFixed(2)} today
                  <div
                    className="budget"
                    style={{ marginTop: 4 }}
                    title="daily budget consumed"
                  >
                    <i
                      style={{
                        width: `${Math.min(100, (hat.spentToday / hat.scope.spend.usdPerDay) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <button
                  onClick={() =>
                    void attempt(async () => {
                      await api.takeHat(pid, hat.key)
                      toast(`You are wearing the ${hat.label} hat`)
                      data.reload()
                      load()
                    })
                  }
                >
                  Take this hat
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <h2 style={{ marginTop: 18 }}>Activity</h2>
      <div className="panel" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Actor</th>
              <th>Hat</th>
              <th>Action</th>
              <th>Target</th>
            </tr>
          </thead>
          <tbody>
            {activity.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  Nothing has happened yet.
                </td>
              </tr>
            )}
            {activity.map((a) => (
              <tr key={a.id}>
                <td className="muted mono">{relativeTime(a.createdAt)}</td>
                <td className={a.actor.startsWith('agent:') ? '' : 'dim'}>
                  {a.actor.startsWith('agent:') ? (
                    <span style={{ color: 'var(--work)' }}>{a.actor}</span>
                  ) : (
                    a.actor
                  )}
                </td>
                <td className="dim">{a.hatKey ?? '—'}</td>
                <td
                  className="mono"
                  style={a.action === 'scope.denied' ? { color: 'var(--fail)' } : {}}
                >
                  {a.action}
                </td>
                <td className="mono muted">{a.target ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
