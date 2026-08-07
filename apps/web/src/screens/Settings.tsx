import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type AgentStatus, type Settings as SettingsData } from '../lib/api.js'
import { useUi } from '../lib/ui.js'

/**
 * Where your bots and your keys live.
 *
 * Two jobs, and the second is the one people forget: it configures the studio's
 * own chat bar, AND it tells you how to point any other MCP client at this same
 * instance. Starframe's claim is that the studio, the CLI and an agent are peers
 * over one store — a settings screen that only configured the studio would quietly
 * make that false.
 */
export function Settings() {
  const navigate = useNavigate()
  const { attempt, toast } = useUi()

  const [data, setData] = useState<SettingsData | null>(null)
  // Availability is a live probe — is the binary on PATH, is a key present. It
  // is fetched alongside settings and REFETCHED after every save, because
  // "saved your key" and "the API agent still says it has no key" is the kind
  // of contradiction that makes people distrust the whole screen.
  const [status, setStatus] = useState<AgentStatus[]>([])
  const [key, setKey] = useState('')

  const load = () => {
    void attempt(async () => {
      const [settings, agents] = await Promise.all([api.settings(), api.agents()])
      setData(settings)
      setStatus(agents.agents)
    })
  }
  useEffect(load, [])

  if (!data) {
    return (
      <div className="content">
        <p className="dim">Loading…</p>
      </div>
    )
  }

  const save = async (patch: Parameters<typeof api.saveSettings>[0], said: string) => {
    const next = await attempt(async () => {
      const saved = await api.saveSettings(patch)
      setStatus((await api.agents()).agents)
      return saved
    })
    if (next) {
      setData(next)
      toast(said)
    }
  }

  return (
    <div className="content" style={{ maxWidth: 760 }}>
      <h1>Settings</h1>
      <p className="dim" style={{ marginTop: 0 }}>
        Agents and provider keys. Both are stored on the server in{' '}
        <code>~/.starframe/config.json</code>, never in the browser.
      </p>

      <div className="stack" style={{ marginTop: 24, gap: 18 }}>
        {/* ---- agents ---- */}
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Agents</h2>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            A CLI agent runs on this machine and signs in itself. An API agent uses the key below.
          </p>

          <table>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Where</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>On</th>
              </tr>
            </thead>
            <tbody>
              {data.agents.map((agent) => {
                const isDefault = data.defaultAgent === agent.key
                return (
                  <tr key={agent.key}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <span>{agent.label}</span>
                        {isDefault && <span className="tag">default</span>}
                        {!agent.verified && (
                          <span className="tag" title="Wired up, but not exercised by us — it may need adjusting.">
                            untested
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="mono muted">{agent.command ?? agent.model}</td>
                    <td>
                      <Availability status={status.find((s) => s.key === agent.key)} />
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                        {!isDefault && (
                          <button
                            className="ghost"
                            onClick={() => void save({ defaultAgent: agent.key }, `${agent.label} is now the default`)}
                          >
                            make default
                          </button>
                        )}
                        <input
                          type="checkbox"
                          checked={agent.enabled}
                          onChange={(e) =>
                            void save(
                              { enable: { [agent.key]: e.target.checked } },
                              e.target.checked ? `${agent.label} on` : `${agent.label} off`,
                            )
                          }
                        />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        {/* ---- key ---- */}
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Anthropic API key</h2>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            Only needed for the API agent — the CLI agents authenticate themselves. The key is
            written to a 0600 file on the server; no route ever returns it.
          </p>

          {data.providers.anthropic.configured ? (
            <div className="row">
              <span className="badge" style={{ color: 'var(--pass)', borderColor: 'var(--pass)' }}>
                configured {data.providers.anthropic.hint}
              </span>
              <span className="muted" style={{ fontSize: 12 }}>
                {data.providers.anthropic.source === 'env'
                  ? 'from ANTHROPIC_API_KEY in the environment — that wins over anything saved here'
                  : 'from ~/.starframe/config.json'}
              </span>
              <span style={{ flex: 1 }} />
              {data.providers.anthropic.source === 'file' && (
                <button onClick={() => void save({ clearAnthropicApiKey: true }, 'Key removed')}>
                  Remove
                </button>
              )}
            </div>
          ) : (
            <span className="badge">not configured</span>
          )}

          <div className="row">
            <input
              type="password"
              value={key}
              placeholder="sk-ant-…"
              style={{ flex: 1 }}
              onChange={(e) => setKey(e.target.value)}
            />
            <button
              className="primary"
              disabled={!key.trim()}
              onClick={() => {
                void save({ anthropicApiKey: key.trim() }, 'Key saved')
                setKey('')
              }}
            >
              Save key
            </button>
          </div>
        </section>

        {/* ---- MCP ---- */}
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Use Starframe from anywhere</h2>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            The chat bar is one client of this MCP server, not a privileged one. Point Claude
            Desktop, a terminal, or any MCP client at the same tools:
          </p>

          {data.mcp.available ? (
            <>
              <pre className="mono code-block">{mcpJson(data)}</pre>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                Set <code>STARFRAME_HAT</code> to a hat key to hold that connection to the hat's
                scope. Writes outside it are refused by the database.
              </p>
            </>
          ) : (
            <p className="dim" style={{ margin: 0 }}>
              Run <code>pnpm build</code> once so the MCP server has a bundle to launch.
            </p>
          )}
        </section>
      </div>

      <div style={{ marginTop: 24 }}>
        <button className="ghost" onClick={() => navigate(-1)}>
          ← Back
        </button>
      </div>
    </div>
  )
}

function Availability({ status }: { status?: AgentStatus }) {
  if (!status) return <span className="muted mono">…</span>
  if (status.available) return <span className="mono" style={{ color: 'var(--pass)' }}>ready</span>
  return (
    <span className="mono muted" title={status.reason}>
      {status.reason}
    </span>
  )
}

const mcpJson = (data: SettingsData): string =>
  JSON.stringify(
    {
      mcpServers: {
        starframe: { command: data.mcp.command, args: data.mcp.args, env: data.mcp.env },
      },
    },
    null,
    2,
  )
