import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Hammer, MonitorPlay, Play, RotateCw, Square, Terminal } from 'lucide-react'
import {
  api,
  playSrc,
  streamBuild,
  streamRun,
  type BuildEvent,
  type BuildStatus,
  type RunEvent,
} from '../lib/api.js'
import { EmptyState, shortVersion, useUi } from '../lib/ui.js'
import type { WorkspaceData } from '../App.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Where you find out whether it is a game.
 *
 * The whole product argues that governed AI game-making beats prompt-to-artifact
 * demos, and this is the only surface where that argument has to survive contact
 * with a running program. So the ordering is deliberate: press one button, watch
 * a real log, play the actual export. No spinner standing in for a build, and no
 * "your game is ready!" screen between you and the pixels.
 *
 * Nothing here names an engine. Which one this project is, whether it is ready,
 * what its version is and what "run for real" means to it all arrive in
 * `status.engine` — so a Godot game, a three.js game and a Phaser game are the
 * same surface with different words in the badge.
 *
 * The panel is the fast loop, not the last word. Every engine also gets **Run
 * for real**, because a browser export is a compromise: Godot's drops threads
 * and half the renderer, and even a web game behaves differently in an iframe
 * than in a window. That button is the escape hatch out of the studio and onto
 * the actual platform.
 */
export function PlayModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [status, setStatus] = useState<BuildStatus | null>(null)
  const [log, setLog] = useState<string[]>([])
  const [building, setBuilding] = useState(false)
  const [running, setRunning] = useState(false)
  const [showLog, setShowLog] = useState(false)
  // Bumped on every successful build so the iframe reloads. Without it the
  // browser keeps the old wasm and the edit you just watched compile does not
  // appear, which reads as "the AI lied about changing it".
  const [stamp, setStamp] = useState(0)
  const [playing, setPlaying] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const runAbort = useRef<AbortController | null>(null)
  const logEnd = useRef<HTMLDivElement | null>(null)

  const refresh = useCallback(async () => {
    const s = await attempt(() => api.buildStatus(pid))
    if (s) {
      setStatus(s)
      // A game left running by an earlier visit to this screen is still running;
      // the button has to say so or the only way to stop it is Activity Monitor.
      setRunning(s.running)
    }
  }, [pid, attempt])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: 'end' })
  }, [log])

  // Only the build stream is abandoned on unmount. The run stream is left alone
  // on purpose — see `stopRun`: navigating away from Play must not close the
  // window you just opened.
  useEffect(() => () => abort.current?.abort(), [])

  const build = async () => {
    setLog([])
    setShowLog(true)
    setBuilding(true)
    const control = new AbortController()
    abort.current = control

    const onEvent = (event: BuildEvent) => {
      if (event.type === 'log') setLog((l) => [...l, event.text])
      if (event.type === 'error') setLog((l) => [...l, `✕ ${event.message}`])
      if (event.type === 'done') {
        setBuilding(false)
        if (event.ok) {
          setStamp((n) => n + 1)
          setPlaying(true)
          setShowLog(false)
          toast(`Built in ${(event.ms / 1000).toFixed(1)}s`)
        } else {
          // Left open on failure. The log IS the error message — a toast saying
          // "build failed" with the reason hidden is the worst of both.
          toast('The build failed — the log says why', 'error')
        }
        void refresh()
      }
    }

    try {
      await streamBuild(pid, onEvent, control.signal)
    } catch (err) {
      if (!control.signal.aborted) {
        setLog((l) => [...l, err instanceof Error ? err.message : String(err)])
        toast(err instanceof Error ? err.message : 'the build could not start', 'error')
      }
      setBuilding(false)
    }
  }

  /**
   * Stop the build.
   *
   * Both halves matter. Aborting the stream is what makes the button feel
   * instant, and the POST is what actually kills the exporter — without it the
   * process keeps running with nobody listening, and the next build refuses with
   * "already building" for reasons the user has no way to see.
   */
  const stop = () => {
    abort.current?.abort()
    void api.stopBuild(pid).catch(() => undefined)
    setBuilding(false)
  }

  const run = async () => {
    setShowLog(true)
    setRunning(true)
    const control = new AbortController()
    runAbort.current = control

    const onEvent = (event: RunEvent) => {
      if (event.type === 'start') {
        setLog((l) => [
          ...l,
          event.native === 'process'
            ? `$ ${event.label} — running the project\n`
            : `opening the build in your browser\n`,
        ])
      }
      if (event.type === 'log') setLog((l) => [...l, event.text])
      if (event.type === 'error') setLog((l) => [...l, `✕ ${event.message}`])
      if (event.type === 'done') {
        setRunning(false)
        setLog((l) => [...l, event.code === null ? '\n[ stopped ]\n' : `\n[ exit ${event.code} ]\n`])
        void refresh()
      }
    }

    try {
      await streamRun(pid, onEvent, control.signal)
    } catch (err) {
      if (!control.signal.aborted) {
        setLog((l) => [...l, err instanceof Error ? err.message : String(err)])
        toast(err instanceof Error ? err.message : 'the game could not start', 'error')
      }
      setRunning(false)
    }
  }

  /**
   * Stop the running game — the POST only, never the stream.
   *
   * The mirror image of `stop` above, and the difference is the point: killing
   * the stream here would leave the game running with the studio no longer
   * watching it. The process ends first; the stream then ends on its own,
   * carrying the exit code back into the log.
   */
  const stopRun = () => {
    void api.stopRun(pid).catch(() => undefined)
  }

  if (!data.project.repoPath) {
    return (
      <EmptyState
        title="This project has no game to run"
        what="Play builds the linked repo and runs it in the browser. Link one on the Adoption surface, or start a new game and Starframe will scaffold it."
        cli="starframe init ."
      />
    )
  }

  const engine = status?.engine
  const ready = engine?.ready ?? false
  // Godot runs from source; a browser handoff has nothing to open until the
  // build exists. Same button, two honestly different preconditions.
  const canRun = ready && (engine?.native === 'process' || (status?.playable ?? false))

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {building ? (
          <Button size="sm" variant="outline" onClick={stop}>
            <Square className="size-3.5" />
            Stop build
          </Button>
        ) : (
          <Button size="sm" onClick={() => void build()} disabled={!ready}>
            <Hammer className="size-3.5" />
            {status?.playable ? 'Rebuild & play' : 'Build & play'}
          </Button>
        )}

        {status?.playable && !building && (
          <>
            <Button size="sm" variant="outline" onClick={() => { setPlaying(true); setStamp((n) => n + 1) }}>
              <Play className="size-3.5" />
              Play last build
            </Button>
            {playing && (
              <Button
                size="sm"
                variant="ghost"
                title="Restart the running game"
                onClick={() => setStamp((n) => n + 1)}
              >
                <RotateCw className="size-3.5" />
                Restart
              </Button>
            )}
          </>
        )}

        {/*
          Run for real. Only offered as a Stop for the engines Starframe actually
          launched a process for — a browser tab belongs to the person who is now
          looking at it, and a Stop button that could not close it would be a
          button that lies.
        */}
        {running && engine?.native === 'process' ? (
          <Button size="sm" variant="outline" onClick={stopRun}>
            <Square className="size-3.5" />
            Stop game
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void run()}
            disabled={!canRun || running}
            title={
              canRun
                ? engine?.native === 'process'
                  ? `Launch the project in ${engine.label} on this machine`
                  : 'Open this build in your own browser'
                : 'Build it first — there is nothing to open yet'
            }
          >
            {engine?.native === 'handoff' ? (
              <ExternalLink className="size-3.5" />
            ) : (
              <MonitorPlay className="size-3.5" />
            )}
            {engine?.native === 'handoff' ? 'Open in my browser' : 'Run for real'}
          </Button>
        )}

        <Button
          size="sm"
          variant="ghost"
          data-active={showLog || undefined}
          onClick={() => setShowLog((v) => !v)}
          className="data-[active]:bg-accent"
        >
          <Terminal className="size-3.5" />
          Log
        </Button>

        <span className="flex-1" />

        {/* Cyan is `working`; it is the only colour allowed to mean "running". */}
        {building && (
          <Badge variant="outline" className="border-[var(--working)] text-[var(--working)]">
            <span className="mr-1.5 inline-block size-1.5 animate-pulse rounded-full bg-[var(--working)]" />
            building
          </Badge>
        )}
        {running && (
          <Badge variant="outline" className="border-[var(--working)] text-[var(--working)]">
            <span className="mr-1.5 inline-block size-1.5 animate-pulse rounded-full bg-[var(--working)]" />
            running
          </Badge>
        )}
        {!building && status?.last && (
          <Badge
            variant="outline"
            className={cn(
              'tabular font-mono',
              status.last.ok
                ? 'border-[var(--pass)] text-[var(--pass)]'
                : 'border-[var(--fail)] text-[var(--fail)]',
            )}
          >
            {status.last.ok ? 'built' : 'failed'} in {(status.last.ms / 1000).toFixed(1)}s
          </Badge>
        )}
        {/*
          `4.7`, not `4.7.stable.official.5b4e0cb0f`. The full string is a build
          identifier and it was wide enough to wrap the toolbar onto a second
          line — it belongs in the tooltip, where you go when you actually need
          to know which build exported your game.
        */}
        <Badge
          variant="outline"
          className="text-subtle-foreground font-mono"
          title={engine?.version ?? undefined}
        >
          {engine
            ? engine.version
              ? `${engine.label} ${shortVersion(engine.version)}`
              : engine.label
            : 'engine'}
        </Badge>
      </div>

      {!ready && engine && (
        <div className="border-border bg-card text-muted-foreground rounded border p-3 text-[13px]">
          <div className="text-foreground mb-1 font-medium">
            {engine.label} cannot build here yet
          </div>
          {engine.reason}
          {/*
            The way out, and it is engine-specific because the situations are not
            alike: Godot is a missing external program, whereas a web engine can
            only fail if Starframe's own install is broken — in which case the
            reason above already says the whole of it.
          */}
          {engine.key === 'godot' && (
            <div className="text-subtle-foreground mt-2 font-mono text-[11px]">
              {engine.binary
                ? 'Open Godot → Editor → Manage Export Templates → Download and Install'
                : 'brew install --cask godot, or set GODOT_BIN to the binary'}
            </div>
          )}
        </div>
      )}

      {showLog && (
        <div className="border-border bg-card h-40 shrink-0 overflow-auto rounded border p-2">
          {log.length === 0 ? (
            <div className="text-subtle-foreground font-mono text-[11.5px]">
              {building ? 'starting the build…' : 'nothing built yet this session'}
            </div>
          ) : (
            log.map((line, i) => (
              <div
                key={i}
                className={cn(
                  'font-mono text-[11.5px] leading-[1.55] whitespace-pre-wrap',
                  /^(ERROR|✕)/.test(line) ? 'text-[var(--fail)]' : 'text-muted-foreground',
                )}
              >
                {line}
              </div>
            ))
          )}
          <div ref={logEnd} />
        </div>
      )}

      {/*
        The mat. DESIGN.md: art sits on --art-mat #1A1A1A with a 24px gutter, a
        1px border and radius <= 4px, and nothing saturated within 120px of it.
        A running game is the most important art this product ever shows, so the
        rule applies here more than anywhere — which is why the status badges
        live up in the toolbar and not beside the frame.
      */}
      <div
        // A size container, so the frame below can be sized in `cqw`/`cqh` and
        // fit the game to the mat in both directions with no measuring code.
        // The units resolve against this element's CONTENT box, which is why the
        // 24px gutter stays a gutter.
        style={{ containerType: 'size' }}
        className="border-border bg-art-mat flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded border p-6"
      >
        {playing && status?.playable ? (
          <iframe
            key={stamp}
            src={playSrc(pid, stamp)}
            title="Your game"
            // The frame IS the game's shape. Left to fill the panel, a 16:9
            // top-down game gets stretched into a portrait viewport and shows a
            // slab of world nobody designed — which reads as a broken game
            // rather than a wrong frame. `min(100cqw, 100cqh × ratio)` is the
            // fit-inside rule written once: whichever axis runs out first wins,
            // and the mat gets its job back as the only thing between the game
            // and the studio.
            style={
              status.viewport
                ? {
                    aspectRatio: `${status.viewport.width} / ${status.viewport.height}`,
                    width: `min(100cqw, calc(100cqh * ${status.viewport.width} / ${status.viewport.height}))`,
                  }
                : undefined
            }
            className={cn('rounded-[4px] border-0 bg-black', !status.viewport && 'h-full w-full')}
            allow="autoplay; gamepad; fullscreen"
          />
        ) : (
          <div className="max-w-[46ch] text-center">
            <div className="text-muted-foreground text-[13px]">
              {status?.playable
                ? 'There is a build ready. Press Play.'
                : 'Nothing has been built yet. Press Build & play.'}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
