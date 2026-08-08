import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FileCode2, FileText, Folder, Lock, RotateCw, Save } from 'lucide-react'
import { api, type FileNode } from '../lib/api.js'
import { CodeEditor } from '../lib/CodeEditor.js'
import { EmptyState, useUi } from '../lib/ui.js'
import type { WorkspaceData } from '../App.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/**
 * The game as files.
 *
 * This surface exists because "an AI is editing your game" is a claim you cannot
 * verify from a chat transcript. The transcript says what the agent believes it
 * did; this says what is on disk. Every other surface in the studio is a view of
 * the database — this one is the only view of the thing that actually runs, and
 * that is why it is worth its own rail entry rather than a tab inside Play.
 */

/** Files an agent edits constantly, hoisted so the tree opens somewhere useful. */
const INTERESTING = /\.(gd|cs|tscn|gdshader)$/i

export function CodeModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [tree, setTree] = useState<FileNode[]>([])
  const [root, setRoot] = useState('')
  const [path, setPath] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [saved, setSaved] = useState('')
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  // Why the open file cannot be written, or null when it can. The server decides
  // this — the same rule that governs the agent — and the editor obeys it rather
  // than keeping a second copy of the list that can drift out of agreement.
  const [locked, setLocked] = useState<string | null>(null)

  const dirty = content !== saved

  const loadTree = useCallback(async () => {
    const out = await attempt(() => api.files(pid))
    if (out) {
      setTree(out.tree)
      setRoot(out.root)
    }
    setLoading(false)
  }, [pid, attempt])

  useEffect(() => {
    void loadTree()
  }, [loadTree])

  const open = useCallback(
    async (next: string) => {
      const out = await attempt(() => api.file(pid, next))
      if (!out) return
      setPath(out.path)
      setContent(out.content)
      setSaved(out.content)
      setLocked(out.writable ? null : (out.reason ?? 'not writable from the studio'))
    },
    [pid, attempt],
  )

  // Land on something. An empty editor next to a tree makes the surface look
  // broken, and the first script is what the user came here to read.
  useEffect(() => {
    if (path || loading || tree.length === 0) return
    const first = flatten(tree).find((n) => INTERESTING.test(n.path)) ?? flatten(tree)[0]
    if (first) void open(first.path)
  }, [tree, path, loading, open])

  const save = useCallback(async () => {
    // ⌘S is bound at the window, so this is also the guard for pressing it while
    // a read-only file is open.
    if (!path || !dirty || locked) return
    const out = await attempt(() => api.saveFile(pid, path, content))
    if (!out) return
    setSaved(content)
    toast(`Saved ${out.path} — press Play to see it`)
    if (out.created) void loadTree()
  }, [pid, path, content, dirty, locked, attempt, toast, loadTree])

  // Ctrl/Cmd+S anywhere on the surface, not only inside the editor: the save
  // shortcut is muscle memory and it should not depend on where focus happens
  // to be sitting.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save])

  const filtered = useMemo(() => (filter.trim() ? prune(tree, filter.toLowerCase()) : tree), [tree, filter])

  if (!data.project.repoPath) {
    return (
      <EmptyState
        title="This project has no game"
        what="Code is the files on disk. Link a repo on the Adoption surface, or start a new game from the project picker and Starframe will scaffold one."
        cli="starframe init ."
      />
    )
  }

  if (loading) return <div className="text-muted-foreground p-4 text-[13px]">Reading the repo…</div>

  return (
    <div className="grid h-full min-h-0 grid-cols-[240px_minmax(0,1fr)] gap-3">
      <div className="border-border bg-card flex min-h-0 flex-col overflow-hidden rounded border">
        <div className="border-border flex items-center gap-1 border-b px-2 py-1.5">
          <Input
            size="sm"
            value={filter}
            placeholder="Filter files"
            onChange={(e) => setFilter(e.target.value)}
            className="h-7 text-[12.5px]"
          />
          <Button
            variant="ghost"
            size="icon-xs"
            title="Re-read the repo from disk"
            onClick={() => void loadTree()}
          >
            <RotateCw />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1">
          <Tree nodes={filtered} depth={0} active={path} onOpen={(p) => void open(p)} forceOpen={filter.trim().length > 0} />
        </div>
        <div className="border-border text-subtle-foreground truncate border-t px-2 py-1.5 font-mono text-[11px]" title={root}>
          {root}
        </div>
      </div>

      <div className="border-border bg-background flex min-h-0 flex-col overflow-hidden rounded border">
        <div className="border-border flex h-9 shrink-0 items-center gap-2 border-b px-2">
          {/* The filename wins the space fight. It is the one thing on this row
              that tells you what you are looking at. */}
          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{path ?? 'no file open'}</span>
          {dirty && (
            <Badge variant="outline" className="border-[var(--working)] text-[var(--working)]">
              unsaved
            </Badge>
          )}
          {locked && (
            // Violet is `blocked` — the machine saying "not through here", which
            // is exactly what this is. Never gold: gold is the accent, and a
            // refusal is not an accent.
            <Badge
              variant="outline"
              className="border-[var(--blocked)] text-[var(--blocked)]"
              title={locked}
            >
              <Lock className="size-3" />
              read-only
            </Badge>
          )}
          {!locked && (
            /*
              Gold, not a status colour: saving is something the user does, and
              DESIGN.md reserves the four hues for what the machine is telling you.
            */
            <Button size="sm" onClick={() => void save()} disabled={!dirty || !path}>
              <Save className="size-3.5" />
              Save
              <span className="text-primary-foreground/60 ml-1 font-mono text-[11px]">⌘S</span>
            </Button>
          )}
        </div>
        {/* The reason gets its own line rather than competing with the filename
            for the header — a truncated explanation is not an explanation. */}
        {locked && (
          <div className="border-border text-subtle-foreground shrink-0 border-b px-2 py-1 text-[12px]">
            {locked}
          </div>
        )}
        <div className="min-h-0 flex-1">
          {path ? (
            <CodeEditor
              path={path}
              value={content}
              readOnly={locked !== null}
              onChange={setContent}
              onSave={() => void save()}
            />
          ) : (
            <div className="text-muted-foreground p-4 text-[13px]">Pick a file on the left.</div>
          )}
        </div>
      </div>
    </div>
  )
}

function Tree({
  nodes,
  depth,
  active,
  onOpen,
  forceOpen,
}: {
  nodes: FileNode[]
  depth: number
  active: string | null
  onOpen: (path: string) => void
  forceOpen: boolean
}) {
  return (
    <>
      {nodes.map((node) =>
        node.dir ? (
          <Dir key={node.path} node={node} depth={depth} active={active} onOpen={onOpen} forceOpen={forceOpen} />
        ) : (
          <button
            key={node.path}
            type="button"
            onClick={() => onOpen(node.path)}
            data-active={active === node.path || undefined}
            style={{ paddingLeft: 8 + depth * 12 }}
            className={cn(
              'flex h-7 w-full items-center gap-1.5 pr-2 text-left text-[12.5px]',
              'text-muted-foreground hover:bg-accent hover:text-foreground',
              'data-[active]:bg-accent data-[active]:text-primary',
            )}
          >
            {INTERESTING.test(node.name) ? (
              <FileCode2 className="size-3.5 shrink-0" />
            ) : (
              <FileText className="size-3.5 shrink-0" />
            )}
            <span className="truncate font-mono">{node.name}</span>
          </button>
        ),
      )}
    </>
  )
}

function Dir({
  node,
  depth,
  active,
  onOpen,
  forceOpen,
}: {
  node: FileNode
  depth: number
  active: string | null
  onOpen: (path: string) => void
  forceOpen: boolean
}) {
  // Open by default. A game scaffold is a dozen files in three folders; making
  // people click twice to find `player.gd` is a tree behaving like a filesystem
  // browser instead of like a table of contents.
  const [open, setOpen] = useState(true)
  const shown = open || forceOpen

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{ paddingLeft: 8 + depth * 12 }}
        className="text-muted-foreground hover:bg-accent hover:text-foreground flex h-7 w-full items-center gap-1.5 pr-2 text-left text-[12.5px]"
      >
        {shown ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
        <Folder className="size-3.5 shrink-0" />
        <span className="truncate font-mono">{node.name}</span>
      </button>
      {shown && (
        <Tree
          nodes={node.children ?? []}
          depth={depth + 1}
          active={active}
          onOpen={onOpen}
          forceOpen={forceOpen}
        />
      )}
    </>
  )
}

const flatten = (nodes: FileNode[]): FileNode[] =>
  nodes.flatMap((n) => (n.dir ? flatten(n.children ?? []) : [n]))

/** Keep a directory only if something under it matches. */
function prune(nodes: FileNode[], needle: string): FileNode[] {
  const out: FileNode[] = []
  for (const node of nodes) {
    if (!node.dir) {
      if (node.path.toLowerCase().includes(needle)) out.push(node)
      continue
    }
    const children = prune(node.children ?? [], needle)
    if (children.length > 0) out.push({ ...node, children })
  }
  return out
}
