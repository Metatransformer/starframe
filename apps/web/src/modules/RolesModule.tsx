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
 *
 * A role's write list is the ONLY thing that grants access. The schema editor
 * can edit it from the other direction, but it is the same field — there is no
 * second place for a permission to be, and therefore no second place for one to
 * be wrong.
 */
export function RolesModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [activity, setActivity] = useState<Activity[]>([])

  const load = useCallback(
    () => void attempt(async () => setActivity(await api.activity(pid, 40))),
    [pid, attempt],
  )
  useEffect(load, [load])

  const assign = async (key: string, type: string, ref: string | null) => {
    const role = await attempt(() => api.assignRole(pid, key, type, ref))
    if (role) {
      toast(type === 'unassigned' ? `${role.label} is unassigned` : `${role.label} → ${ref ?? type}`)
      data.reload()
      load()
    }
  }

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Crew &amp; scopes</h1>
      <p className="dim" style={{ marginTop: 0, maxWidth: '72ch' }}>
        A role is held by a person or an agent. Its scope is enforced in the write path, not in a
        prompt — an agent holding a role is structurally incapable of writing outside it. Handing a
        contractor a role is the same mechanism as assigning an agent.
      </p>

      <div style={{ display: 'grid', gap: 12 }}>
        {data.roles.map((role) => (
          <div className="panel" key={role.key}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ fontSize: 20, width: 28 }}>{role.glyph}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row">
                  <strong>{role.label}</strong>
                  <span className={`dot ${role.status}`} />
                  <span className="mono muted">{role.status}</span>
                  <code className="muted">role:{role.key}</code>
                </div>
                <div className="dim" style={{ fontSize: 12.5 }}>{role.description}</div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  <span className="kicker" style={{ marginRight: 4 }}>may write</span>
                  {role.scope.write.map((w) => (
                    <span className="tag" key={w}>{w}</span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
                  <span className="kicker" style={{ marginRight: 4 }}>may call</span>
                  {role.scope.call.map((c) => (
                    <span className="tag" key={c}>{c}</span>
                  ))}
                </div>
              </div>

              <div className="stack" style={{ width: 250, gap: 6 }}>
                <div className="field">
                  <label>Held by</label>
                  <select
                    value={
                      role.holderType === 'agent'
                        ? `agent:${role.holderRef ?? MODELS[0]}`
                        : role.holderType === 'human'
                          ? 'human'
                          : 'unassigned'
                    }
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === 'unassigned') void assign(role.key, 'unassigned', null)
                      else if (v === 'human') void assign(role.key, 'human', 'local')
                      else void assign(role.key, 'agent', v.replace('agent:', ''))
                    }}
                  >
                    <option value="unassigned">— unassigned —</option>
                    <option value="human">You</option>
                    {MODELS.map((m) => (
                      <option key={m} value={`agent:${m}`}>agent · {m}</option>
                    ))}
                  </select>
                </div>
                <div className="mono muted" style={{ fontSize: 11 }}>
                  ${role.spentToday.toFixed(2)} / ${role.scope.spend.usdPerDay.toFixed(2)} today
                  <div className="budget" style={{ marginTop: 4 }} title="daily budget consumed">
                    <i
                      style={{
                        width: `${Math.min(100, (role.spentToday / role.scope.spend.usdPerDay) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <button
                  onClick={() =>
                    void attempt(async () => {
                      await api.takeRole(pid, role.key)
                      toast(`You now hold the ${role.label} role`)
                      data.reload()
                      load()
                    })
                  }
                >
                  Take this role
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
              <th>Role</th>
              <th>Action</th>
              <th>Target</th>
            </tr>
          </thead>
          <tbody>
            {activity.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">Nothing has happened yet.</td>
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
                <td className="dim">{a.roleKey ?? '—'}</td>
                <td className="mono" style={a.action === 'scope.denied' ? { color: 'var(--fail)' } : {}}>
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
