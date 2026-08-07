import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type Project } from '../lib/api.js'
import { EmptyState, relativeTime, useUi } from '../lib/ui.js'
import { HeroScene } from '@/components/hero-scene'
import { Wordmark } from '@/components/logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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

interface TemplateSummary {
  key: string
  label: string
  description: string
  kinds: number
  hats: string[]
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
    <div className="h-full overflow-auto">
      {/* The one screen with no user art on it, so the one screen the
          illustration gets to run. See components/hero-scene.tsx. */}
      <div className="relative h-[300px] overflow-hidden">
        <HeroScene className="absolute inset-0" />
        <div className="relative mx-auto flex h-full max-w-[940px] flex-col justify-end px-6 pb-10">
          <Wordmark size={30} />
          <p className="mt-3 mb-0 max-w-[52ch] text-[15px] text-[#C9C4BA]">
            A project is a graph, a set of hats and a board. Everything else is a module
            you install or leave out.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-[940px] px-6 pb-16">
        <div className="mt-6 flex items-center gap-2">
          <span className="kicker">store</span>
          <Badge variant="outline" className="font-mono">
            {store || '…'}
          </Badge>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-[360px_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>New project</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pname" className="text-[13px]">
                  Name
                </Label>
                <Input
                  id="pname"
                  size="sm"
                  value={name}
                  placeholder="Valenfeld"
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void create()}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ptpl" className="text-[13px]">
                  Template
                </Label>
                <Select value={template} onValueChange={setTemplate}>
                  <SelectTrigger id="ptpl" size="sm" className="w-full">
                    <SelectValue placeholder="Choose a template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.key} value={t.key}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {chosen && (
                <p className="m-0 text-[12.5px] text-muted-foreground">
                  {chosen.description}
                  <br />
                  <span className="tabular">
                    {chosen.kinds} kinds · {chosen.hats.length} hats
                  </span>
                </p>
              )}

              <Button size="sm" onClick={() => void create()} disabled={!name.trim()}>
                Create project
              </Button>

              <p className="m-0 text-xs text-subtle-foreground">
                A template only seeds kinds, hats and columns. None of it is fixed — the
                kernel has no opinion about what a game is made of.
              </p>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-3">
            <h2>Existing</h2>
            {projects.length === 0 ? (
              <EmptyState
                title="No projects yet"
                what="Create one on the left, or import an existing game so an agent can plug its data in."
                cli="starframe init my-game --template rpg-world"
              />
            ) : (
              <Card className="overflow-hidden py-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Project</TableHead>
                      <TableHead>Template</TableHead>
                      <TableHead>Modules</TableHead>
                      <TableHead className="text-right">Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {projects.map((p) => (
                      <TableRow
                        key={p.id}
                        tabIndex={0}
                        role="link"
                        className="cursor-pointer"
                        onClick={() => navigate(`/p/${p.id}/board`)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' && navigate(`/p/${p.id}/board`)
                        }
                      >
                        <TableCell className="font-medium text-primary">{p.name}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {p.template ?? '—'}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-subtle-foreground">
                          {p.modules.join(' ')}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {relativeTime(p.updatedAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
