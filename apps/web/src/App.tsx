import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { Bot, ChevronLeft, X } from 'lucide-react'
import { api, setActingAs, type Hat, type Kind, type Project, type Stats } from './lib/api.js'
import { EmptyState, StatusDot, UiProvider, useUi } from './lib/ui.js'
import { ProjectPicker } from './screens/ProjectPicker.js'
import { Settings } from './screens/Settings.js'
import { ChatPanel } from './panels/ChatPanel.js'
import { WikiModule } from './modules/WikiModule.js'
import { ArtModule } from './modules/ArtModule.js'
import { BoardModule } from './modules/BoardModule.js'
import { HatsModule } from './modules/HatsModule.js'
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
 * Which surface a hat opens into.
 *
 * The rail is HATS, not modules — a hat is the role you are wearing, and the
 * tools follow from the role. Anything not listed lands in the wiki filtered to
 * the kinds that hat owns, which is the correct default: most roles are mostly
 * authoring.
 */
const HAT_SURFACE: Record<string, string> = {
  producer: 'board',
  'art-director': 'art',
}

const surfaceForHat = (key: string): string => HAT_SURFACE[key] ?? 'wiki'

const SURFACES: Array<[string, string, string]> = [
  ['board', 'Board', 'producer'],
  ['wiki', 'Wiki', 'doc'],
  ['art', 'Art Studio', 'art-director'],
  ['hats', 'Crew & Scopes', 'character'],
]

export interface WorkspaceData {
  project: Project
  kinds: Kind[]
  hats: Hat[]
  stats: Stats | null
  activeHat: string | null
  reload: () => void
}

function Workspace() {
  const { pid = '', surface = 'board' } = useParams()
  const navigate = useNavigate()
  const { attempt } = useUi()

  const [project, setProject] = useState<Project | null>(null)
  const [kinds, setKinds] = useState<Kind[]>([])
  const [hats, setHats] = useState<Hat[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [activeHat, setActiveHat] = useState<string | null>(null)
  const [store, setStore] = useState('')
  const [loading, setLoading] = useState(true)

  const reload = useCallback(() => {
    void attempt(async () => {
      const [p, k, h, s, health] = await Promise.all([
        api.project(pid),
        api.kinds(pid),
        api.hats(pid),
        api.stats(pid),
        api.health(),
      ])
      setProject(p)
      setKinds(k)
      setHats(h)
      setStats(s)
      setStore(health.store)
      setLoading(false)
    })
  }, [pid, attempt])

  useEffect(() => {
    reload()
  }, [reload])

  // Wearing a hat in the UI sends it on every request, so the studio is subject
  // to the same scope checks an agent is. If the art-director hat cannot write
  // characters, neither can you while wearing it — which is the only way to
  // find out that a scope is wrong before an agent does.
  useEffect(() => {
    setActingAs({ actor: 'human:local', hat: activeHat, card: null })
  }, [activeHat])

  const pickHat = (key: string | null) => {
    setActiveHat(key)
    if (key) navigate(`/p/${pid}/${surfaceForHat(key)}`)
  }

  if (loading || !project) {
    return (
      <div className="p-4 text-[13px] text-muted-foreground">Loading…</div>
    )
  }

  const data: WorkspaceData = { project, kinds, hats, stats, activeHat, reload }

  return (
    <div className="grid h-full grid-cols-[228px_minmax(0,1fr)_auto] overflow-hidden">
      <nav className="flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-border bg-card px-2 py-3">
        <div className="flex items-center gap-2 px-2 pb-2">
          <StarMark size={18} frame={false} />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium leading-tight">
              {project.name}
            </div>
            <div className="kicker mt-1">{project.template ?? 'blank'}</div>
          </div>
        </div>

        <Separator className="my-1" />

        <div className="kicker px-2 pt-2 pb-1.5">Hats</div>
        {hats.map((hat) => (
          <Button
            key={hat.key}
            variant="ghost"
            size="sm"
            data-active={activeHat === hat.key || undefined}
            onClick={() => pickHat(hat.key)}
            title={hat.description}
            className={cn(
              'w-full justify-start gap-2 px-2 font-normal',
              'data-[active]:bg-accent data-[active]:text-foreground',
            )}
          >
            <Cartridge
              name={hat.key}
              glyph={hat.glyph}
              className={activeHat === hat.key ? 'text-primary' : 'text-muted-foreground'}
            />
            <span className="min-w-0 flex-1 truncate text-left">{hat.label}</span>
            <StatusDot status={hat.status} title={`${hat.label}: ${hat.status}`} />
          </Button>
        ))}

        <div className="kicker px-2 pt-4 pb-1.5">Surfaces</div>
        {SURFACES.map(([key, label, plate]) => (
          <Button
            key={key}
            variant="ghost"
            size="sm"
            data-active={surface === key || undefined}
            onClick={() => navigate(`/p/${pid}/${key}`)}
            className={cn(
              'w-full justify-start gap-2 px-2 font-normal',
              'data-[active]:bg-accent data-[active]:text-foreground',
            )}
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
          className="w-full justify-start gap-2 px-2 font-normal text-muted-foreground"
          onClick={() => navigate('/settings')}
        >
          <Bot className="size-3.5" />
          Agents &amp; keys
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-2 px-2 font-normal text-muted-foreground"
          onClick={() => navigate('/')}
        >
          <ChevronLeft className="size-3.5" />
          All projects
        </Button>
      </nav>

      <div className="flex min-w-0 flex-col overflow-hidden">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
          <span className="kicker">{surface}</span>

          {activeHat && (
            <Badge variant="outline" className="gap-1 border-primary/50 pr-1">
              <span className="text-muted-foreground">wearing</span>
              {hats.find((h) => h.key === activeHat)?.label}
              <Button
                variant="ghost"
                size="icon-xs"
                className="size-4 rounded-sm"
                aria-label="Take off hat"
                onClick={() => pickHat(null)}
              >
                <X />
              </Button>
            </Badge>
          )}

          <span className="flex-1" />

          {stats && (
            <>
              <Badge variant="outline" className="tabular font-mono">
                {stats.nodes} nodes
              </Badge>
              <Badge
                variant="outline"
                className={cn(
                  'tabular font-mono',
                  stats.brokenLinks > 0 && 'border-[var(--fail)] text-[var(--fail)]',
                )}
              >
                {stats.brokenLinks} broken links
              </Badge>
              <Badge variant="outline" className="tabular font-mono">
                ${stats.spentToday.toFixed(2)} today
              </Badge>
            </>
          )}
          <Badge variant="outline" className="font-mono text-subtle-foreground">
            {store}
          </Badge>
        </header>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          {surface === 'board' && <BoardModule pid={pid} data={data} />}
          {surface === 'wiki' && <WikiModule pid={pid} data={data} />}
          {surface === 'art' && <ArtModule pid={pid} data={data} />}
          {surface === 'hats' && <HatsModule pid={pid} data={data} />}
          {!['board', 'wiki', 'art', 'hats'].includes(surface) && (
            <EmptyState
              title="No such surface"
              what="That module is not installed in this project."
              cli={`starframe module add ${surface}`}
            />
          )}
        </div>

        <CrewStrip pid={pid} hats={hats} onTake={reload} activeHat={activeHat} onWear={pickHat} />
      </div>

      {/* Third column, not an overlay. A panel that floats over the board covers
          the thing the agent is editing, and you end up toggling it constantly. */}
      <ChatPanel
        pid={pid}
        hat={activeHat}
        hatLabel={activeHat ? (hats.find((h) => h.key === activeHat)?.label ?? activeHat) : null}
      />
    </div>
  )
}

function CrewStrip({
  pid,
  hats,
  onTake,
  activeHat,
  onWear,
}: {
  pid: string
  hats: Hat[]
  onTake: () => void
  activeHat: string | null
  onWear: (key: string) => void
}) {
  const { attempt, toast } = useUi()

  const take = async (key: string) => {
    // No confirmation. The promise of a control surface over an agentic process
    // is that a human can seize the wheel instantly; a modal breaks that promise.
    const hat = await attempt(() => api.takeHat(pid, key))
    if (hat) {
      toast(`You are wearing the ${hat.label} hat`)
      onWear(key)
      onTake()
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-border bg-card px-2 py-1.5">
      {hats.map((hat) => (
        <Button
          key={hat.key}
          variant="ghost"
          size="sm"
          data-active={activeHat === hat.key || undefined}
          onClick={() => void take(hat.key)}
          title={
            hat.holderType === 'unassigned'
              ? `Take the ${hat.label} hat`
              : `Take the ${hat.label} hat from ${hat.holderRef}`
          }
          className={cn(
            'shrink-0 gap-2 px-2 font-normal text-muted-foreground',
            'data-[active]:bg-accent data-[active]:text-foreground',
          )}
        >
          <StatusDot status={hat.status} />
          <Cartridge name={hat.key} glyph={hat.glyph} size={14} />
          <span className="text-[12px]">{hat.label}</span>
          <span className="font-mono text-[11px] text-subtle-foreground">
            {hat.holderType === 'unassigned' ? 'free' : (hat.holderRef ?? hat.holderType)}
          </span>
          {hat.spentToday > 0 && (
            <span className="tabular font-mono text-[11px] text-subtle-foreground">
              ${hat.spentToday.toFixed(2)}
            </span>
          )}
        </Button>
      ))}
    </div>
  )
}
