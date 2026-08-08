import { spawn } from 'node:child_process'
import { platform } from 'node:os'

/**
 * Running the game for real, on this machine.
 *
 * The web export is the fastest way to see a change and it is the wrong way to
 * ship most games. Anything that wants a gamepad, real fullscreen, threads,
 * shader compilation that does not go through WebGL, a file dialog, a native
 * plugin, or more than a couple of hundred megabytes of memory either runs badly
 * in a canvas or does not run in one at all. A studio that could only ever see
 * its game inside an iframe would be a studio for making a demo of a game.
 *
 * So the Play surface has two verbs, and they are not the same verb with a
 * different renderer:
 *
 *   Build & play  — the export, in the panel, in three seconds. The edit loop.
 *   Run for real  — the actual engine, the actual window, on your actual GPU.
 *
 * "For real" means something different per engine and it is worth being literal
 * about which. Godot gets its own binary run against the project directory, with
 * the engine's stdout piped back so a crash lands in the same log the export
 * does. A three.js or Phaser game's real target IS a browser, so it opens in the
 * user's own browser rather than the studio's embedded one — which is where
 * pointer lock, fullscreen, gamepads and devtools actually behave.
 */

export type NativeKind = 'process' | 'handoff'

export interface NativeRun {
  kind: NativeKind
  /** Resolves when the process exits. `handoff` runs resolve immediately. */
  done: Promise<{ ok: boolean; code: number | null }>
  /** Ask it to stop. A no-op for a handoff — the browser tab is not ours. */
  stop: () => void
}

/**
 * Run a Godot project in the real engine.
 *
 * `--path <dir>` runs the project; it does not open the editor. Output is piped
 * rather than inherited so a `push_error` or a script crash reaches the studio's
 * log instead of a terminal nobody is looking at.
 */
export function runGodot(
  binary: string,
  root: string,
  onLog: (line: string) => void,
): NativeRun {
  onLog(`$ ${binary} --path ${root}\n`)
  const child = spawn(binary, ['--path', root], { cwd: root, shell: false })

  const emit = (d: Buffer) => onLog(stripAnsi(d.toString()))
  child.stdout.on('data', emit)
  child.stderr.on('data', emit)

  const done = new Promise<{ ok: boolean; code: number | null }>((resolve) => {
    child.on('error', (err) => {
      onLog(`could not start Godot: ${String(err)}\n`)
      resolve({ ok: false, code: null })
    })
    child.on('close', (code) => {
      onLog(`\ngame exited (${code ?? 'signalled'})\n`)
      // A game the player quits normally exits 0; anything else is worth seeing
      // as a failure even though the run itself "worked".
      resolve({ ok: code === 0, code })
    })
  })

  return {
    kind: 'process',
    done,
    stop: () => {
      // SIGTERM first: Godot flushes its log and closes the window cleanly, and
      // a game killed with SIGKILL can leave a half-written save behind.
      child.kill('SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }, 3000).unref?.()
    },
  }
}

/** The platform's "open this the way the user would have" command. */
function opener(): { command: string; args: string[] } | null {
  switch (platform()) {
    case 'darwin':
      return { command: '/usr/bin/open', args: [] }
    case 'win32':
      // `start` is a cmd builtin; the empty string is the window title argument,
      // without which a quoted URL is swallowed as the title.
      return { command: 'cmd', args: ['/c', 'start', ''] }
    default:
      return { command: 'xdg-open', args: [] }
  }
}

/**
 * Hand a URL to the user's own browser.
 *
 * The URL is always built by the caller from the server's own bind address and
 * the project id — never from anything in a request — so there is nothing here
 * that a prompt or a page could steer. It is still refused unless it is a
 * loopback http URL, because "spawn the OS handler for an arbitrary string" is
 * the kind of primitive that only stays safe while someone is watching it.
 */
export function openInBrowser(url: string, onLog: (line: string) => void): NativeRun {
  const settled = (ok: boolean) => ({
    kind: 'handoff' as const,
    done: Promise.resolve({ ok, code: ok ? 0 : 1 }),
    stop: () => undefined,
  })

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    onLog(`refusing to open a URL that will not parse: ${url}\n`)
    return settled(false)
  }
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]']
  if (parsed.protocol !== 'http:' || !loopback.includes(parsed.hostname)) {
    onLog(`refusing to open ${parsed.protocol}//${parsed.hostname} — only local http URLs\n`)
    return settled(false)
  }

  const how = opener()
  if (!how) {
    onLog(`open this in your browser: ${url}\n`)
    return settled(false)
  }

  onLog(`$ ${how.command} ${url}\n`)
  const child = spawn(how.command, [...how.args, url], { shell: false, stdio: 'ignore' })
  // Detached from the studio's lifetime on purpose: the browser tab should
  // outlive the SSE stream that opened it.
  child.unref()

  onLog('opened in your browser — the tab is yours now, not the studio\'s\n')
  return settled(true)
}

// eslint-disable-next-line no-control-regex
const ANSI = /\[[0-9;]*m/g
const stripAnsi = (s: string): string => s.replace(ANSI, '')
