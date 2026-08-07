import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { api, type AgentStatus, type Settings as SettingsData } from '../lib/api.js'
import { useUi } from '../lib/ui.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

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
    return <div className="p-4 text-[13px] text-muted-foreground">Loading…</div>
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
    <div className="mx-auto flex max-w-[820px] flex-col gap-5 p-6">
      <div>
        <h1 className="m-0 text-[22px] font-semibold">Settings</h1>
        <p className="m-0 mt-1 text-[13px] text-muted-foreground">
          Agents and provider keys. Both are stored on the server in{' '}
          <Code>~/.starframe/config.json</Code>, never in the browser.
        </p>
      </div>

      {/* ---- agents ---- */}
      <Card>
        <CardHeader>
          <CardTitle>Agents</CardTitle>
          <CardDescription>
            A CLI agent runs on this machine and signs in itself. An API agent uses the key below.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agent</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">On</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.agents.map((agent) => {
                const isDefault = data.defaultAgent === agent.key
                return (
                  <TableRow key={agent.key}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span>{agent.label}</span>
                        {isDefault && (
                          <Badge variant="outline" className="font-normal">
                            default
                          </Badge>
                        )}
                        {!agent.verified && (
                          <Badge
                            variant="outline"
                            className="font-normal text-subtle-foreground"
                            title="Wired up, but not exercised by us — it may need adjusting."
                          >
                            untested
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {agent.command ?? agent.model}
                    </TableCell>
                    <TableCell>
                      <Availability status={status.find((s) => s.key === agent.key)} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-2">
                        {!isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void save({ defaultAgent: agent.key }, `${agent.label} is now the default`)
                            }
                          >
                            make default
                          </Button>
                        )}
                        <input
                          type="checkbox"
                          className="size-3.5 accent-[var(--gold)]"
                          aria-label={`Enable ${agent.label}`}
                          checked={agent.enabled}
                          onChange={(e) =>
                            void save(
                              { enable: { [agent.key]: e.target.checked } },
                              e.target.checked ? `${agent.label} on` : `${agent.label} off`,
                            )
                          }
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* ---- key ---- */}
      <Card>
        <CardHeader>
          <CardTitle>Anthropic API key</CardTitle>
          <CardDescription>
            Only needed for the API agent — the CLI agents authenticate themselves. The key is
            written to a 0600 file on the server; no route ever returns it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {data.providers.anthropic.configured ? (
            <div className="flex items-center gap-3">
              <Badge
                variant="outline"
                className="font-mono font-normal"
                style={{ color: 'var(--pass)', borderColor: 'var(--pass)' }}
              >
                configured {data.providers.anthropic.hint}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {data.providers.anthropic.source === 'env'
                  ? 'from ANTHROPIC_API_KEY in the environment — that wins over anything saved here'
                  : 'from ~/.starframe/config.json'}
              </span>
              <span className="flex-1" />
              {data.providers.anthropic.source === 'file' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void save({ clearAnthropicApiKey: true }, 'Key removed')}
                >
                  Remove
                </Button>
              )}
            </div>
          ) : (
            <Badge variant="outline" className="font-normal text-muted-foreground">
              not configured
            </Badge>
          )}

          <div className="flex items-center gap-2">
            <Input
              type="password"
              value={key}
              placeholder="sk-ant-…"
              className="h-7 flex-1 text-[13px]"
              onChange={(e) => setKey(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!key.trim()}
              onClick={() => {
                void save({ anthropicApiKey: key.trim() }, 'Key saved')
                setKey('')
              }}
            >
              Save key
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* ---- MCP ---- */}
      <Card>
        <CardHeader>
          <CardTitle>Use Starframe from anywhere</CardTitle>
          <CardDescription>
            The chat bar is one client of this MCP server, not a privileged one. Point Claude
            Desktop, a terminal, or any MCP client at the same tools.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {data.mcp.available ? (
            <>
              <pre className="m-0 overflow-x-auto rounded-md border border-border bg-background p-3 font-mono text-[11.5px] leading-relaxed text-muted-foreground">
                {mcpJson(data)}
              </pre>
              <p className="m-0 text-xs text-muted-foreground">
                Set <Code>STARFRAME_ROLE</Code> to a role key to hold that connection to the role's
                scope. Writes outside it are refused by the database.
              </p>
            </>
          ) : (
            <p className="m-0 text-[13px] text-muted-foreground">
              Run <Code>pnpm build</Code> once so the MCP server has a bundle to launch.
            </p>
          )}
        </CardContent>
      </Card>

      <Button
        variant="ghost"
        size="sm"
        className="self-start gap-2 text-muted-foreground"
        onClick={() => navigate(-1)}
      >
        <ChevronLeft className="size-3.5" />
        Back
      </Button>
    </div>
  )
}

function Availability({ status }: { status?: AgentStatus }) {
  if (!status) return <span className="font-mono text-muted-foreground">…</span>
  if (status.available) {
    return (
      <span className="font-mono" style={{ color: 'var(--pass)' }}>
        ready
      </span>
    )
  }
  return (
    <span className="font-mono text-muted-foreground" title={status.reason}>
      {status.reason}
    </span>
  )
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-foreground">{children}</code>
)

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
