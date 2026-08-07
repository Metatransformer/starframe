import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type Project } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'

interface TemplateSummary {
  key: string
  label: string
  description: string
  types: number
  roles: string[]
}

export function ProjectPicker() {
  const navigate = useNavigate()
  const { attempt, toast } = useUi()
  const [projects, setProjects] = useState<Project[]>([])
  const [templates, setTemplates] = useState<TemplateSummary[]>([])
  const [name, setName] = useState('')
  const [template, setTemplate] = useState('rpg-world')
  const [store, setStore] = useState('')

  const load = () =>
    void attempt(async () => {
      const [p, t, h] = await Promise.all([api.projects(), api.templates(), api.health()])
      setProjects(p)
      setTemplates(t)
      setStore(h.store)
    })

  useEffect(load, [])

  const create = async () => {
    if (!name.trim()) return
    const project = await attempt(() => api.createProject(name.trim(), template))
    if (project) {
      toast(`Created ${project.name}`)
      navigate(`/p/${project.id}/board`)
    }
  }

  const chosen = templates.find((t) => t.key === template)

  return (
    <div className="content" style={{ maxWidth: 940, margin: '0 auto', paddingTop: 48 }}>
      <div className="kicker">Starframe</div>
      <h1>Projects</h1>
      <p className="dim" style={{ marginTop: 0 }}>
        A project is a graph, a set of roles and a board. Everything else is a module you
        install or leave out. <span className="badge">{store}</span>
      </p>

      <div className="grid2" style={{ marginTop: 26 }}>
        <div className="panel stack">
          <h2>New project</h2>
          <div className="field">
            <label htmlFor="pname">Name</label>
            <input
              id="pname"
              value={name}
              placeholder="Valenfeld"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void create()}
            />
          </div>
          <div className="field">
            <label htmlFor="ptpl">Template</label>
            <select id="ptpl" value={template} onChange={(e) => setTemplate(e.target.value)}>
              {templates.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          {chosen && (
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              {chosen.description}
              <br />
              {chosen.types} types · {chosen.roles.length} roles
            </p>
          )}
          <button className="primary" onClick={() => void create()} disabled={!name.trim()}>
            Create project
          </button>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            A template only seeds types, roles and columns. None of it is fixed — the kernel
            has no opinion about what a game is made of.
          </p>
        </div>

        <div className="stack">
          <h2>Existing</h2>
          {projects.length === 0 ? (
            <EmptyState
              title="No projects yet"
              what="Create one on the left, or import an existing game so an agent can plug its data in."
              cli="starframe init my-game --template rpg-world"
            />
          ) : (
            <div className="panel" style={{ padding: 0 }}>
              <table>
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Template</th>
                    <th>Modules</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr
                      key={p.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navigate(`/p/${p.id}/board`)}
                    >
                      <td style={{ color: 'var(--accent)' }}>{p.name}</td>
                      <td className="dim">{p.template ?? '—'}</td>
                      <td className="mono muted">{p.modules.join(' ')}</td>
                      <td className="dim">{relativeTime(p.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
