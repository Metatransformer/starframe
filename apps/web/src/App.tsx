import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { api, setActingAs, type Hat, type Kind, type Project, type Stats } from './lib/api.js'
import { EmptyState, UiProvider, useUi } from './lib/ui.js'
import { ProjectPicker } from './screens/ProjectPicker.js'
import { WikiModule } from './modules/WikiModule.js'
import { ArtModule } from './modules/ArtModule.js'
import { BoardModule } from './modules/BoardModule.js'
import { HatsModule } from './modules/HatsModule.js'
import { AdoptionModule } from './modules/AdoptionModule.js'

export function App() {
  return (
    <UiProvider>
      <Routes>
        <Route path="/" element={<ProjectPicker />} />
        <Route path="/p/:pid" element={<Navigate to="board" replace />} />
        <Route path="/p/:pid/:surface" element={<Workspace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </UiProvider>
  )
}

/**
 * A HAT IS A MODE. A SURFACE IS A PLACE.
 *
 * Hats used to navigate too, which meant the rail could light "producer" and
 * "Wiki" at once while producer routes to the board — two "you are here"
 * markers disagreeing inside a 216px column. Wearing a hat sends it on every
 * request (see below); it changes what you are ALLOWED to do, not where you
 * are. So it no longer moves you, and it gets a filled row instead of the gold
 * edge rule that means "this is the page you are on".
 */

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

  // Toggling: clicking the hat you are wearing takes it off. A mode you cannot
  // leave is a trap, and "no hat" is a legitimate state — it is how you look at
  // the project without a scope narrowing what you can see.
  // `null` takes the hat off outright — that is the topbar's ✕, which should not
  // depend on which hat happens to be worn.
  const pickHat = (key: string | null) => {
    setActiveHat((prev) => (key !== null && prev === key ? null : key))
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

        {/*
          Adoption sits ABOVE the hats and outside them. No hat owns it — the
          producer does not adopt the assets layer on behalf of the art
          director. It is the frame every hat works inside, so it is the first
          thing in the rail and it is scoped to the project, not to a role.
        */}
        <div className="rail-section kicker">Project</div>
        <div className="list">
          <button
            className={`list-item ${surface === 'adoption' ? 'active' : ''}`}
            onClick={() => navigate(`/p/${pid}/adoption`)}
          >
            Adoption
          </button>
        </div>

        <div className="rail-section kicker" id="rail-hats">
          Hats
        </div>
        <div className="list" role="group" aria-labelledby="rail-hats">
          {hats.map((hat) => (
            <button
              key={hat.key}
              className="hat"
              aria-pressed={activeHat === hat.key}
              onClick={() => pickHat(hat.key)}
              title={hat.description}
            >
              <span className="hat-glyph" aria-hidden="true">
                {hat.glyph}
              </span>
              <span className="hat-label">{hat.label}</span>
              {/* Status by colour ALONE is unreadable to a third of colourblind
                  users. The dot is decorative; the word carries the meaning. */}
              <span className={`dot ${hat.status}`} aria-hidden="true" />
              <span className="sr-only">{hat.status}</span>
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
        <div className="rail-section">
          <button className="ghost" style={{ width: '100%' }} onClick={() => navigate('/')}>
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
          {surface === 'adoption' && <AdoptionModule pid={pid} data={data} />}
          {surface === 'board' && <BoardModule pid={pid} data={data} />}
          {surface === 'wiki' && <WikiModule pid={pid} data={data} />}
          {surface === 'art' && <ArtModule pid={pid} data={data} />}
          {surface === 'hats' && <HatsModule pid={pid} data={data} />}
          {!['adoption', 'board', 'wiki', 'art', 'hats'].includes(surface) && (
            <EmptyState
              title="No such surface"
              what="That module is not installed in this project."
              cli={`starframe module add ${surface}`}
            />
          )}
        </div>

        <CrewStrip pid={pid} hats={hats} onTake={reload} activeHat={activeHat} onWear={pickHat} />
      </div>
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
