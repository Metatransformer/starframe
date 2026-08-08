import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check } from 'lucide-react'
import { api, type EngineOption, type GodotStatus, type Project } from '../lib/api.js'
import { EmptyState, relativeTime, shortVersion, useUi } from '../lib/ui.js'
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
import { cn } from '@/lib/utils'

interface TemplateSummary {
  key: string
  label: string
  description: string
  types: number
  roles: string[]
}

/**
 * The front door.
 *
 * Two ways in, and their order on the screen is an argument. "New game" is
 * first and larger, because the sentence this product is built around is
 * "I want to build a game" — not "I want to model a game". The documentation-only
 * project still exists, because a studio adopting Starframe onto a five-year-old
 * Unity repo is the other real customer, but it is the second door now.
 */
export function ProjectPicker() {
  const navigate = useNavigate()
  const { attempt, toast } = useUi()
  const [projects, setProjects] = useState<Project[]>([])
  const [templates, setTemplates] = useState<TemplateSummary[]>([])
  const [engines, setEngines] = useState<EngineOption[]>([])
  const [godot, setGodot] = useState<GodotStatus | null>(null)
  const [store, setStore] = useState('')

  const [name, setName] = useState('')
  const [engine, setEngine] = useState('godot')
  const [gameTemplate, setGameTemplate] = useState('topdown')
  const [busy, setBusy] = useState(false)

  // The graph template for a documentation-only project. Kept separate from
  // `gameTemplate` on purpose: they are different vocabularies that happen to
  // share a word, and one input for both is how you end up making a Godot
  // platformer seeded with a film-production schema.
  const [docName, setDocName] = useState('')
  const [docTemplate, setDocTemplate] = useState('rpg-world')

  const load = () =>
    void attempt(async () => {
      const [p, t, h, e] = await Promise.all([
        api.projects(),
        api.templates(),
        api.health(),
        api.engines(),
      ])
      setProjects(p)
      setTemplates(t)
      setStore(h.store)
      setEngines(e.engines)
      setGodot(e.godot)
    })

  useEffect(load, [])

  const chosenEngine = engines.find((e) => e.key === engine)
  const chosenTemplate = chosenEngine?.templates.find((t) => t.key === gameTemplate)

  /**
   * Changing the engine changes what a template even is.
   *
   * `topdown` is a Godot template and `phaser-topdown` is a Phaser one; they are
   * different vocabularies that happen to describe the same kind of game. Left
   * alone, the selection would survive the switch, nothing would look selected,
   * and Create would come back with "Top-down explorer is a godot template, not
   * three" — an error about an internal key, for a mistake the user never made.
   * So the switch carries the choice with it: the new engine's first template.
   */
  const pickEngine = (key: string) => {
    setEngine(key)
    const first = engines.find((e) => e.key === key)?.templates[0]
    if (first) setGameTemplate(first.key)
  }

  const createGame = async () => {
    if (!name.trim() || busy) return
    setBusy(true)
    const made = await attempt(() =>
      api.createGame({ name: name.trim(), engine, gameTemplate }),
    )
    setBusy(false)
    if (!made) return
    // The scaffold ships adopted. Saying so here is the one moment the user can
    // see that governance was not something they had to remember to turn on.
    toast(
      made.init.adopted.length > 0
        ? `${made.project.name} — governed from commit one (${made.init.adopted.join(', ')})`
        : `Created ${made.project.name}`,
    )
    navigate(`/p/${made.project.id}/play`)
  }

  const createProject = async () => {
    if (!docName.trim()) return
    const project = await attempt(() => api.createProject(docName.trim(), docTemplate))
    if (project) {
      toast(`Created ${project.name}`)
      navigate(`/p/${project.id}/board`)
    }
  }

  const open = (p: Project) => navigate(`/p/${p.id}/${p.repoPath ? 'play' : 'board'}`)
  const chosenDoc = templates.find((t) => t.key === docTemplate)

  return (
    <div className="h-full overflow-auto">
      {/* The one screen with no user art on it, so the one screen the
          illustration gets to run. See components/hero-scene.tsx. */}
      <div className="relative h-[300px] overflow-hidden">
        <HeroScene className="absolute inset-0" />
        <div className="relative mx-auto flex h-full max-w-[940px] flex-col justify-end px-6 pb-10">
          <Wordmark size={30} />
          <p className="mt-3 mb-0 max-w-[52ch] text-[15px] text-[#C9C4BA]">
            Make a game with an AI and keep it from turning to slop. The engine project, the
            canon, the board and the gate are one thing here.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-[940px] px-6 pb-16">
        <div className="mt-6 flex items-center gap-2">
          <span className="kicker">store</span>
          <Badge variant="outline" className="font-mono">
            {store || '…'}
          </Badge>
          {/*
            Only when it is the answer to a question being asked. Godot is the
            one engine here with an external prerequisite, so "godot not ready"
            next to a three.js game would be a warning about nothing — and a
            standing warning about nothing is how people learn to ignore the row.
          */}
          {godot && engine === 'godot' && (
            <Badge
              variant="outline"
              className={cn(
                'font-mono',
                godot.ready ? 'border-[var(--pass)] text-[var(--pass)]' : 'text-subtle-foreground',
              )}
              title={godot.reason ?? godot.version ?? godot.binary ?? ''}
            >
              {godot.ready && godot.version ? `godot ${shortVersion(godot.version)}` : 'godot not ready'}
            </Badge>
          )}
        </div>

        <Card className="mt-5">
          <CardHeader>
            <CardTitle>New game</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="gname" className="text-[13px]">
                  Name
                </Label>
                <Input
                  id="gname"
                  size="sm"
                  value={name}
                  placeholder="Valenfeld"
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void createGame()}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="gengine" className="text-[13px]">
                  Engine
                </Label>
                <Select value={engine} onValueChange={pickEngine}>
                  <SelectTrigger id="gengine" size="sm" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {engines.map((e) => (
                      <SelectItem key={e.key} value={e.key} disabled={!e.available}>
                        {e.label}
                        {!e.available && ' — governed only'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {chosenEngine && !chosenEngine.available ? (
              <p className="text-muted-foreground m-0 text-[13px]">
                {chosenEngine.note}. Create the project in {chosenEngine.label}, then link it on
                the Adoption surface and Starframe will govern it from there.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <span className="kicker">Template</span>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(chosenEngine?.templates ?? []).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setGameTemplate(t.key)}
                      data-active={gameTemplate === t.key || undefined}
                      className={cn(
                        'border-border hover:border-border-strong flex flex-col gap-1 rounded border p-3 text-left transition-colors',
                        'data-[active]:border-primary',
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-[13px] font-medium">
                        {t.label}
                        {gameTemplate === t.key && <Check className="text-primary size-3.5" />}
                      </span>
                      <span className="text-muted-foreground text-[12.5px]">{t.description}</span>
                    </button>
                  ))}
                </div>
                {chosenTemplate && (
                  <p className="text-subtle-foreground m-0 text-[12.5px]">
                    First frame: {chosenTemplate.firstFrame}
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center gap-3">
              <Button
                size="sm"
                onClick={() => void createGame()}
                disabled={!name.trim() || busy || !chosenTemplate}
              >
                {busy ? 'Scaffolding…' : 'Create game'}
              </Button>
              <p className="text-subtle-foreground m-0 text-xs">
                Writes a real {chosenEngine?.label ?? 'engine'} project, commits it, and registers
                the pre-push gate — so the baseline is zero and every layer is governed before the
                first prompt.
              </p>
            </div>
          </CardContent>
        </Card>

        <div className="mt-6 grid gap-6 lg:grid-cols-[360px_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="text-[13px]">Documentation only</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-muted-foreground m-0 text-[12.5px]">
                No engine project. A graph, roles and a board for a game that already exists
                somewhere else — link its repo afterwards.
              </p>
              <Input
                size="sm"
                value={docName}
                placeholder="Name"
                onChange={(e) => setDocName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void createProject()}
              />
              <Select value={docTemplate} onValueChange={setDocTemplate}>
                <SelectTrigger size="sm" className="w-full">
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
              {chosenDoc && (
                <p className="text-subtle-foreground m-0 text-[12px]">
                  {chosenDoc.description}
                  <br />
                  <span className="tabular">
                    {chosenDoc.types} types · {chosenDoc.roles.length} roles
                  </span>
                </p>
              )}
              <Button size="sm" variant="outline" onClick={() => void createProject()} disabled={!docName.trim()}>
                Create project
              </Button>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-3">
            <h2>Existing</h2>
            {projects.length === 0 ? (
              <EmptyState
                title="Nothing here yet"
                what="Make a game above, or bring one you already have and Starframe will adopt it."
                cli="starframe init ."
              />
            ) : (
              <Card className="overflow-hidden py-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Project</TableHead>
                      <TableHead>Engine</TableHead>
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
                        onClick={() => open(p)}
                        onKeyDown={(e) => e.key === 'Enter' && open(p)}
                      >
                        <TableCell className="text-primary font-medium">{p.name}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {p.engine ?? (p.repoPath ? 'linked' : '—')}
                        </TableCell>
                        <TableCell className="text-subtle-foreground font-mono text-xs">
                          {p.modules.join(' ')}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-right">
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
