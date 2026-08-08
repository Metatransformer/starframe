import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { Bot, ChevronLeft, X } from 'lucide-react'
import { api, setActingAs, type Project, type Role, type Stats, type TypeWithUsage } from './lib/api.js'
import { EmptyState, StatusDot, UiProvider, useUi } from './lib/ui.js'
import { RefProvider, forgetResolved } from './lib/refs.js'
import { Palette } from './lib/Palette.js'
import { ProjectPicker } from './screens/ProjectPicker.js'
import { Settings } from './screens/Settings.js'
import { ChatPanel } from './panels/ChatPanel.js'
import { WikiModule } from './modules/WikiModule.js'
import { SchemaModule } from './modules/SchemaModule.js'
import { ArtModule } from './modules/ArtModule.js'
import { BoardModule } from './modules/BoardModule.js'
import { RolesModule } from './modules/RolesModule.js'
import { AdoptionModule } from './modules/AdoptionModule.js'
import { CodeModule } from './modules/CodeModule.js'
import { PlayModule } from './modules/PlayModule.js'
import { Cartridge } from '@/components/cartridge'
import { StarMark } from '@/components/logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

export function App() {
  return (
    <UiProvider>
      <Routes>
        <Route path="/" element={<ProjectPicker />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/p/:pid" element={<Navigate to="board" replace />} />
        <Route path="/p/:pid/:surface" element={<Workspace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </UiProvider>
  )
}

/**
 * `[key, label, cartridge plate]`. The plate is drawn, never the label.
 *
 * Two groups, and the split is the product's whole claim. GAME is the thing that
 * runs — files on disk, an export, a gate. STUDIO is the graph you reason about
 * it with. Every competitor has the first half; the argument Starframe is making
 * is that the second half is what stops the first from turning to slop, so they
 * sit in one rail, one click apart, rather than in separate apps.
 */
const GAME_SURFACES: Array<[string, string, string]> = [
  ['play', 'Play', 'tile'],
  ['code', 'Code', 'node'],
  ['adoption', 'Adoption', 'gate'],
]

const STUDIO_SURFACES: Array<[string, string, string]> = [
  ['board', 'Board', 'producer'],
  ['wiki', 'Wiki', 'doc'],
  ['art', 'Art Studio', 'art-director'],
  ['schema', 'Schema', 'node'],
  ['roles', 'Crew & Scopes', 'character'],
]

const SURFACES = [...GAME_SURFACES, ...STUDIO_SURFACES]

export interface WorkspaceData {
  project: Project
  types: TypeWithUsage[]
  roles: Role[]
  stats: Stats | null
  activeRole: string | null
  reload: () => void
}

/** The one rail-button shape, shared by roles and surfaces so they read as one list. */
const railItem = cn(
  'w-full justify-start gap-2 px-2 font-normal',
  'data-[active]:bg-accent data-[active]:text-foreground',
)

function Workspace() {
  const { pid = '', surface = 'board' } = useParams()
  const navigate = useNavigate()
  const { attempt } = useUi()

  const [project, setProject] = useState<Project | null>(null)
  const [types, setTypes] = useState<TypeWithUsage[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [activeRole, setActiveRole] = useState<string | null>(null)
  const [store, setStore] = useState('')
  const [loading, setLoading] = useState(true)

  const reload = useCallback(() => {
    void attempt(async () => {
      const [p, t, r, s, health] = await Promise.all([
        api.project(pid),
        api.types(pid),
        api.roles(pid),
        api.stats(pid),
        api.health(),
      ])
      setProject(p)
      setTypes(t)
      setRoles(r)
      setStats(s)
      setStore(health.store)
      setLoading(false)
    })
  }, [pid, attempt])

  useEffect(() => {
    forgetResolved()
    reload()
  }, [reload])

  // Holding a role in the UI sends it on every request, so the studio is subject
  // to the same scope checks an agent is. If the art-director role cannot write
  // characters, neither can you while holding it — which is the only way to find
  // out that a scope is wrong before an agent does.
  useEffect(() => {
    setActingAs({ actor: 'human:local', role: activeRole, card: null })
  }, [activeRole])

  /**
   * Taking a role changes who the agent is, and nothing else.
   *
   * It used to also navigate — Producer opened the Board, everyone else the
   * Wiki. That was defensible when every surface was a document. It is not now:
   * you take Level Designer *while watching your game run* so the agent's next
   * write is scoped, and being thrown off the Play surface for it destroys the
   * only reason you took the role. A mode picker that moves you is a router.
   */
  const pickRole = (key: string | null) => setActiveRole(key)

  if (loading || !project) {
    return <div className="text-muted-foreground p-4 text-[13px]">Loading…</div>
  }

  const data: WorkspaceData = { project, types, roles, stats, activeRole, reload }

  return (
    <RefProvider projectId={pid}>
      {/* Three columns: nav, surface, chat. `minmax(0,1fr)` on the middle one so
          a wide board scrolls inside itself instead of shoving the chat panel
          off the right edge. */}
      <div className="grid h-full grid-cols-[228px_minmax(0,1fr)_auto] overflow-hidden">
        <nav className="border-border bg-card flex min-h-0 flex-col gap-1 overflow-y-auto border-r px-2 py-3">
          <div className="flex items-center gap-2 px-2 pb-2">
            <StarMark size={18} frame={false} />
            <div className="min-w-0">
              <div className="truncate text-[13px] leading-tight font-medium">{project.name}</div>
              <div className="kicker mt-1">{project.template ?? 'blank'}</div>
            </div>
          </div>

          <Separator className="my-1" />

          {/*
            The game comes first in the rail, and Adoption sits with it — above
            the roles and outside them. No role owns adoption: the producer does
            not adopt the assets layer on behalf of the art director. All three
            are the frame every role works inside, scoped to the project rather
            than to a person.
          */}
          <div className="kicker px-2 pt-2 pb-1.5">Game</div>
          {GAME_SURFACES.map(([key, label, plate]) => (
            <Button
              key={key}
              variant="ghost"
              size="sm"
              data-active={surface === key || undefined}
              onClick={() => navigate(`/p/${pid}/${key}`)}
              className={railItem}
            >
              <Cartridge
                name={plate}
                className={surface === key ? 'text-primary' : 'text-muted-foreground'}
              />
              <span className="flex-1 text-left">{label}</span>
            </Button>
          ))}

          <div className="kicker px-2 pt-4 pb-1.5">Roles</div>
          {roles.map((role) => (
            <Button
              key={role.key}
              variant="ghost"
              size="sm"
              data-active={activeRole === role.key || undefined}
              onClick={() => pickRole(role.key)}
              title={role.description}
              className={railItem}
            >
              <Cartridge
                name={role.key}
                glyph={role.glyph}
                className={activeRole === role.key ? 'text-primary' : 'text-muted-foreground'}
              />
              <span className="min-w-0 flex-1 truncate text-left">{role.label}</span>
              <StatusDot status={role.status} title={`${role.label}: ${role.status}`} />
            </Button>
          ))}

          <div className="kicker px-2 pt-4 pb-1.5">Studio</div>
          {STUDIO_SURFACES.map(([key, label, plate]) => (
            <Button
              key={key}
              variant="ghost"
              size="sm"
              data-active={surface === key || undefined}
              onClick={() => navigate(`/p/${pid}/${key}`)}
              className={railItem}
            >
              <Cartridge
                name={plate}
                className={surface === key ? 'text-primary' : 'text-muted-foreground'}
              />
              <span className="flex-1 text-left">{label}</span>
            </Button>
          ))}

          <div className="flex-1" />
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground w-full justify-start gap-2 px-2 font-normal"
            onClick={() => navigate('/settings')}
          >
            <Bot className="size-3.5" />
            Agents &amp; keys
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground w-full justify-start gap-2 px-2 font-normal"
            onClick={() => navigate('/')}
          >
            <ChevronLeft className="size-3.5" />
            All projects
          </Button>
        </nav>

        <div className="flex min-w-0 flex-col overflow-hidden">
          <header className="border-border flex h-11 shrink-0 items-center gap-2 border-b px-3">
            <span className="kicker">{surface}</span>

            {activeRole && (
              <Badge variant="outline" className="border-primary/50 gap-1 pr-1">
                <span className="text-muted-foreground">acting as</span>
                {roles.find((r) => r.key === activeRole)?.label}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="size-4 rounded-sm"
                  aria-label="Stop acting as this role"
                  onClick={() => pickRole(null)}
                >
                  <X />
                </Button>
              </Badge>
            )}

            <span className="flex-1" />

            <Palette pid={pid} />

            {stats && (
              <>
                <Badge variant="outline" className="tabular font-mono">
                  {stats.objects} pages
                </Badge>
                <Badge variant="outline" className="tabular font-mono">
                  {stats.assets} images
                </Badge>
                <Badge
                  variant="outline"
                  title="References that point at something not written yet — usually a to-do"
                  className={cn(
                    'tabular font-mono',
                    stats.brokenLinks > 0 && 'border-[var(--fail)] text-[var(--fail)]',
                  )}
                >
                  {stats.brokenLinks} unwritten
                </Badge>
                <Badge variant="outline" className="tabular font-mono">
                  ${stats.spentToday.toFixed(2)} today
                </Badge>
              </>
            )}
            <Badge variant="outline" className="text-subtle-foreground font-mono">
              {store}
            </Badge>
          </header>

          <div className="min-h-0 flex-1 overflow-auto p-4">
            {surface === 'play' && <PlayModule pid={pid} data={data} />}
            {surface === 'code' && <CodeModule pid={pid} data={data} />}
            {surface === 'adoption' && <AdoptionModule pid={pid} data={data} />}
            {surface === 'board' && <BoardModule pid={pid} data={data} />}
            {surface === 'wiki' && <WikiModule pid={pid} data={data} />}
            {surface === 'art' && <ArtModule pid={pid} data={data} />}
            {surface === 'schema' && <SchemaModule pid={pid} data={data} />}
            {surface === 'roles' && <RolesModule pid={pid} data={data} />}
            {!SURFACES.some(([key]) => key === surface) && (
              <EmptyState
                title="No such surface"
                what="That module is not installed in this project."
                cli={`starframe module add ${surface}`}
              />
            )}
          </div>

          <CrewStrip
            pid={pid}
            roles={roles}
            onTake={reload}
            activeRole={activeRole}
            onHold={pickRole}
          />
        </div>

        {/* Third column, not an overlay. A panel that floats over the board covers
            the thing the agent is editing, and you end up toggling it constantly. */}
        <ChatPanel
          pid={pid}
          role={activeRole}
          roleLabel={
            activeRole ? (roles.find((r) => r.key === activeRole)?.label ?? activeRole) : null
          }
        />
      </div>
    </RefProvider>
  )
}

function CrewStrip({
  pid,
  roles,
  onTake,
  activeRole,
  onHold,
}: {
  pid: string
  roles: Role[]
  onTake: () => void
  activeRole: string | null
  onHold: (key: string) => void
}) {
  const { attempt, toast } = useUi()

  const take = async (key: string) => {
    // No confirmation. The promise of a control surface over an agentic process
    // is that a human can seize the wheel instantly; a modal breaks that promise.
    const role = await attempt(() => api.takeRole(pid, key))
    if (role) {
      toast(`You now hold the ${role.label} role`)
      onHold(key)
      onTake()
    }
  }

  return (
    <div className="border-border bg-card flex shrink-0 items-center gap-1 overflow-x-auto border-t px-2 py-1.5">
      {roles.map((role) => (
        <Button
          key={role.key}
          variant="ghost"
          size="sm"
          data-active={activeRole === role.key || undefined}
          onClick={() => void take(role.key)}
          title={
            role.holderType === 'unassigned'
              ? `Take the ${role.label} role`
              : `Take the ${role.label} role from ${role.holderRef}`
          }
          className={cn(
            'text-muted-foreground shrink-0 gap-2 px-2 font-normal',
            'data-[active]:bg-accent data-[active]:text-foreground',
          )}
        >
          <StatusDot status={role.status} />
          <Cartridge name={role.key} glyph={role.glyph} size={14} />
          <span className="text-[12px]">{role.label}</span>
          <span className="text-subtle-foreground font-mono text-[11px]">
            {role.holderType === 'unassigned' ? 'free' : (role.holderRef ?? role.holderType)}
          </span>
          {role.spentToday > 0 && (
            <span className="tabular text-subtle-foreground font-mono text-[11px]">
              ${role.spentToday.toFixed(2)}
            </span>
          )}
        </Button>
      ))}
    </div>
  )
}
