import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type Activity } from '../lib/api.js'
import { relativeTime, StatusDot, useUi } from '../lib/ui.js'
import { Cartridge } from '@/components/cartridge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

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
        type === 'unassigned' ? `${hat.label} is unassigned` : `${hat.label} → ${ref ?? type}`,
      )
      data.reload()
      load()
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <h1>Crew &amp; scopes</h1>
      <p className="m-0 max-w-[72ch] text-[13px] text-muted-foreground">
        A hat is a role, worn by a person or an agent. Its scope is enforced in the write
        path, not in a prompt — an agent wearing a hat is structurally incapable of writing
        outside it. Handing a contractor a hat is the same mechanism as assigning an agent.
      </p>

      <div className="grid gap-3">
        {data.hats.map((hat) => {
          const cap = hat.scope.spend.usdPerDay
          const pct = cap > 0 ? (hat.spentToday / cap) * 100 : 0
          return (
            <Card key={hat.key}>
              <CardContent className="flex items-start gap-4">
                <Cartridge
                  name={hat.key}
                  glyph={hat.glyph}
                  size={22}
                  className="mt-0.5 text-muted-foreground"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <strong className="text-[13px]">{hat.label}</strong>
                    <StatusDot status={hat.status} />
                    <span className="font-mono text-[11px] text-subtle-foreground">
                      {hat.status}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-muted-foreground">
                    {hat.description}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="kicker mr-1">may write</span>
                    {hat.scope.write.map((w) => (
                      <Badge variant="secondary" key={w}>
                        {w}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="kicker mr-1">may call</span>
                    {hat.scope.call.map((c) => (
                      <Badge variant="secondary" key={c}>
                        {c}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex w-[250px] shrink-0 flex-col gap-2">
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-[13px]">Worn by</Label>
                    <Select
                      value={
                        hat.holderType === 'agent'
                          ? `agent:${hat.holderRef ?? MODELS[0]}`
                          : hat.holderType === 'human'
                            ? 'human'
                            : 'unassigned'
                      }
                      onValueChange={(v) => {
                        if (v === 'unassigned') void assign(hat.key, 'unassigned', null)
                        else if (v === 'human') void assign(hat.key, 'human', 'local')
                        else void assign(hat.key, 'agent', v.replace('agent:', ''))
                      }}
                    >
                      <SelectTrigger size="sm" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unassigned">— unassigned —</SelectItem>
                        <SelectItem value="human">You</SelectItem>
                        {MODELS.map((m) => (
                          <SelectItem key={m} value={`agent:${m}`}>
                            agent · {m}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="tabular font-mono text-[11px] text-subtle-foreground">
                    ${hat.spentToday.toFixed(2)} / ${cap.toFixed(2)} today
                    <div
                      className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-muted"
                      title="daily budget consumed"
                    >
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.min(100, pct)}%`,
                          background: pct >= 100 ? 'var(--fail)' : 'var(--muted-foreground)',
                        }}
                      />
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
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
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <h2 className="mt-4">Activity</h2>
      <Card className="overflow-hidden py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Hat</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {activity.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-subtle-foreground">
                  Nothing has happened yet.
                </TableCell>
              </TableRow>
            )}
            {activity.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-mono text-subtle-foreground">
                  {relativeTime(a.createdAt)}
                </TableCell>
                <TableCell
                  className={cn(
                    a.actor.startsWith('agent:')
                      ? 'text-[var(--working)]'
                      : 'text-muted-foreground',
                  )}
                >
                  {a.actor}
                </TableCell>
                <TableCell className="text-muted-foreground">{a.hatKey ?? '—'}</TableCell>
                <TableCell
                  className={cn(
                    'font-mono',
                    a.action === 'scope.denied' && 'text-[var(--fail)]',
                  )}
                >
                  {a.action}
                </TableCell>
                <TableCell className="font-mono text-subtle-foreground">
                  {a.target ?? ''}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
