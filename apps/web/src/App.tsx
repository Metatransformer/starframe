import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { api, setActingAs, type Project, type Role, type Stats, type TypeWithUsage } from './lib/api.js'
import { EmptyState, UiProvider, useUi } from './lib/ui.js'
import { RefProvider, forgetResolved } from './lib/refs.js'
import { Palette } from './lib/Palette.js'
import { ProjectPicker } from './screens/ProjectPicker.js'
import { WikiModule } from './modules/WikiModule.js'
import { SchemaModule } from './modules/SchemaModule.js'
import { ArtModule } from './modules/ArtModule.js'
import { BoardModule } from './modules/BoardModule.js'
import { RolesModule } from './modules/RolesModule.js'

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
 * Which surface a role opens into.
 *
 * The rail is ROLES, not modules — a role is what you are doing, and the tools
 * follow from that. Anything not listed lands in the wiki, which is the correct
 * default: most roles are mostly authoring.
 */
const ROLE_SURFACE: Record<string, string> = {
  producer: 'board',
  'art-director': 'art',
}

const SURFACES: Array<[string, string]> = [
  ['board', 'Board'],
  ['wiki', 'Wiki'],
  ['art', 'Art Studio'],
  ['schema', 'Schema'],
  ['roles', 'Crew & Scopes'],
]

export interface WorkspaceData {
  project: Project
  types: TypeWithUsage[]
  roles: Role[]
  stats: Stats | null
  activeRole: string | null
  reload: () => void
}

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

  const pickRole = (key: string | null) => {
    setActiveRole(key)
    if (key) navigate(`/p/${pid}/${ROLE_SURFACE[key] ?? 'wiki'}`)
  }

  if (loading || !project) {
    return (
      <div className="content">
        <p className="dim">Loading…</p>
      </div>
    )
  }

  const data: WorkspaceData = { project, types, roles, stats, activeRole, reload }

  return (
    <RefProvider projectId={pid}>
      <div className="app">
        <nav className="rail">
          <div className="rail-head">
            <div className="rail-title">{project.name}</div>
            <div className="kicker" style={{ marginTop: 3 }}>{project.template ?? 'blank'}</div>
          </div>

          <div className="rail-section kicker">Roles</div>
          <div className="list">
            {roles.map((role) => (
              <button
                key={role.key}
                className={`hat ${activeRole === role.key ? 'active' : ''}`}
                onClick={() => pickRole(role.key)}
                title={role.description}
              >
                <span className="hat-glyph">{role.glyph}</span>
                <span className="hat-label">{role.label}</span>
                <span className={`dot ${role.status}`} />
              </button>
            ))}
          </div>

          <div className="rail-section kicker">Surfaces</div>
          <div className="list">
            {SURFACES.map(([key, label]) => (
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
            {activeRole && (
              <span className="badge" style={{ borderColor: 'var(--accent-dim)' }}>
                acting as: {roles.find((r) => r.key === activeRole)?.label}
                <button
                  className="ghost"
                  style={{ padding: '0 0 0 8px', fontSize: 11 }}
                  onClick={() => pickRole(null)}
                >
                  ✕
                </button>
              </span>
            )}
            <span className="spacer" />
            <Palette pid={pid} />
            {stats && (
              <>
                <span className="badge">{stats.objects} pages</span>
                <span className="badge">{stats.assets} images</span>
                <span
                  className="badge"
                  style={stats.brokenLinks ? { color: 'var(--fail)', borderColor: 'var(--fail)' } : {}}
                  title="References that point at something not written yet — usually a to-do"
                >
                  {stats.brokenLinks} unwritten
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

          <CrewStrip pid={pid} roles={roles} onTake={reload} activeRole={activeRole} onHold={pickRole} />
        </div>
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
    <div className="crew">
      {roles.map((role) => (
        <button
          key={role.key}
          className="crew-item"
          onClick={() => void take(role.key)}
          title={
            role.holderType === 'unassigned'
              ? `Take the ${role.label} role`
              : `Take the ${role.label} role from ${role.holderRef}`
          }
          style={activeRole === role.key ? { color: 'var(--ink)', background: 'var(--panel)' } : {}}
        >
          <span className={`dot ${role.status}`} />
          <span>{role.glyph}</span>
          <span style={{ fontSize: 12 }}>{role.label}</span>
          <span className="mono muted">
            {role.holderType === 'unassigned' ? 'free' : (role.holderRef ?? role.holderType)}
          </span>
          {role.spentToday > 0 && <span className="mono muted">${role.spentToday.toFixed(2)}</span>}
        </button>
      ))}
    </div>
  )
}
