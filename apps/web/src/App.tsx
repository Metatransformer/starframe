import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { api, setActingAs, type Hat, type Kind, type Project, type Stats } from './lib/api.js'
import { EmptyState, UiProvider, useUi } from './lib/ui.js'
import { ProjectPicker } from './screens/ProjectPicker.js'
import { Settings } from './screens/Settings.js'
import { ChatPanel } from './panels/ChatPanel.js'
import { WikiModule } from './modules/WikiModule.js'
import { ArtModule } from './modules/ArtModule.js'
import { BoardModule } from './modules/BoardModule.js'
import { HatsModule } from './modules/HatsModule.js'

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
      <div className="content">
        <p className="dim">Loading…</p>
      </div>
    )
  }

  const data: WorkspaceData = { project, kinds, hats, stats, activeHat, reload }

  return (
    <div className="app">
      <nav className="rail">
        <div className="rail-head">
          <div className="rail-title">{project.name}</div>
          <div className="kicker" style={{ marginTop: 3 }}>
            {project.template ?? 'blank'}
          </div>
        </div>

        <div className="rail-section kicker">Hats</div>
        <div className="list">
          {hats.map((hat) => (
            <button
              key={hat.key}
              className={`hat ${activeHat === hat.key ? 'active' : ''}`}
              onClick={() => pickHat(hat.key)}
              title={hat.description}
            >
              <span className="hat-glyph">{hat.glyph}</span>
              <span className="hat-label">{hat.label}</span>
              <span className={`dot ${hat.status}`} />
            </button>
          ))}
        </div>

        <div className="rail-section kicker">Surfaces</div>
        <div className="list">
          {[
            ['board', 'Board'],
            ['wiki', 'Wiki'],
            ['art', 'Art Studio'],
            ['hats', 'Crew & Scopes'],
          ].map(([key, label]) => (
            <button
              key={key}
              className={`list-item ${surface === key ? 'active' : ''}`}
              onClick={() => navigate(`/p/${pid}/${key}`)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1 }} />
        <div className="rail-section stack" style={{ gap: 2 }}>
          <button className="ghost" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate('/settings')}>
            Agents &amp; keys
          </button>
          <button className="ghost" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate('/')}>
            ← All projects
          </button>
        </div>
      </nav>

      <div className="main">
        <header className="topbar">
          <span className="kicker">{surface}</span>
          {activeHat && (
            <span className="badge" style={{ borderColor: 'var(--accent-dim)' }}>
              wearing: {hats.find((h) => h.key === activeHat)?.label}
              <button
                className="ghost"
                style={{ padding: '0 0 0 8px', fontSize: 11 }}
                onClick={() => pickHat(null)}
              >
                ✕
              </button>
            </span>
          )}
          <span className="spacer" />
          {stats && (
            <>
              <span className="badge">{stats.nodes} nodes</span>
              <span
                className="badge"
                style={stats.brokenLinks ? { color: 'var(--fail)', borderColor: 'var(--fail)' } : {}}
              >
                {stats.brokenLinks} broken links
              </span>
              <span className="badge">${stats.spentToday.toFixed(2)} today</span>
            </>
          )}
          <span className="badge">{store}</span>
        </header>

        <div className="content">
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
    <div className="crew">
      {hats.map((hat) => (
        <button
          key={hat.key}
          className="crew-item"
          onClick={() => void take(hat.key)}
          title={
            hat.holderType === 'unassigned'
              ? `Take the ${hat.label} hat`
              : `Take the ${hat.label} hat from ${hat.holderRef}`
          }
          style={activeHat === hat.key ? { color: 'var(--ink)', background: 'var(--panel)' } : {}}
        >
          <span className={`dot ${hat.status}`} />
          <span>{hat.glyph}</span>
          <span style={{ fontSize: 12 }}>{hat.label}</span>
          <span className="mono muted">
            {hat.holderType === 'unassigned' ? 'free' : (hat.holderRef ?? hat.holderType)}
          </span>
          {hat.spentToday > 0 && (
            <span className="mono muted">${hat.spentToday.toFixed(2)}</span>
          )}
        </button>
      ))}
    </div>
  )
}
