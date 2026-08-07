import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type Activity } from '../lib/api.js'
import { StatusDot, relativeTime, useUi } from '../lib/ui.js'
import { Cartridge } from '@/components/cartridge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
      toast(
        type === 'unassigned' ? `${role.label} is unassigned` : `${role.label} → ${ref ?? type}`,
      )
      data.reload()
      load()
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1>Crew &amp; scopes</h1>
        <p className="text-muted-foreground mt-1.5 mb-0 max-w-[72ch] text-[13px]">
          A role is held by a person or an agent. Its scope is enforced in the write path, not in
          a prompt — an agent holding a role is structurally incapable of writing outside it.
          Handing a contractor a role is the same mechanism as assigning an agent.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {data.roles.map((role) => {
          const budget = role.scope.spend.usdPerDay
          const pct = budget > 0 ? (role.spentToday / budget) * 100 : 0
          return (
            <section
              key={role.key}
              className="border-border bg-card flex items-start gap-3 rounded-md border p-3"
            >
              <Cartridge
                name={role.key}
                glyph={role.glyph}
                size={24}
                className="text-muted-foreground mt-0.5"
              />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-[14px]">{role.label}</strong>
                  <StatusDot status={role.status} />
                  <span className="text-subtle-foreground font-mono text-[11px]">
                    {role.status}
                  </span>
                  <code className="text-subtle-foreground font-mono text-[11px]">
                    role:{role.key}
                  </code>
                </div>
                <p className="text-muted-foreground mt-1 mb-0 text-[12.5px]">{role.description}</p>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="kicker mr-1">may write</span>
                  {role.scope.write.map((w) => (
                    <Badge variant="outline" className="font-normal" key={w}>
                      {w}
                    </Badge>
                  ))}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="kicker mr-1">may call</span>
                  {role.scope.call.map((c) => (
                    <Badge variant="outline" className="font-normal" key={c}>
                      {c}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="flex w-[230px] shrink-0 flex-col gap-2">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-[12.5px] font-normal">Held by</Label>
                  <Select
                    value={
                      role.holderType === 'agent'
                        ? `agent:${role.holderRef ?? MODELS[0]}`
                        : role.holderType === 'human'
                          ? 'human'
                          : 'unassigned'
                    }
                    onValueChange={(v) => {
                      if (v === 'unassigned') void assign(role.key, 'unassigned', null)
                      else if (v === 'human') void assign(role.key, 'human', 'local')
                      else void assign(role.key, 'agent', v.replace('agent:', ''))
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

                <div className="tabular text-subtle-foreground font-mono text-[11px]">
                  ${role.spentToday.toFixed(2)} / ${budget.toFixed(2)} today
                  <div
                    className="bg-muted mt-1 h-[3px] w-full overflow-hidden rounded-full"
                    title="daily budget consumed"
                  >
                    <span
                      className="block h-full"
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        background: pct > 100 ? 'var(--fail)' : 'var(--working)',
                      }}
                    />
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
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
                </Button>
              </div>
            </section>
          )
        })}
      </div>

      <h2 className="mt-3">Activity</h2>
      <div className="border-border overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {activity.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">
                  Nothing has happened yet.
                </TableCell>
              </TableRow>
            )}
            {activity.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="text-subtle-foreground font-mono">
                  {relativeTime(a.createdAt)}
                </TableCell>
                {/* An agent's name is cyan for the same reason the working dot
                    is: this row was written by something running, not by you. */}
                <TableCell
                  className={cn(
                    a.actor.startsWith('agent:')
                      ? 'text-[var(--working)]'
                      : 'text-muted-foreground',
                  )}
                >
                  {a.actor}
                </TableCell>
                <TableCell className="text-muted-foreground">{a.roleKey ?? '—'}</TableCell>
                <TableCell
                  className={cn(
                    'font-mono',
                    a.action === 'scope.denied' && 'text-[var(--fail)]',
                  )}
                >
                  {a.action}
                </TableCell>
                <TableCell className="text-subtle-foreground font-mono">{a.target ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
