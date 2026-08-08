import { NAME_TOKEN, SLUG_TOKEN } from './template.js'
import { bundledVersion } from './web.js'

/**
 * The parts every TypeScript game gets, whichever library draws the pixels.
 *
 * A three.js game and a Phaser game disagree about almost everything above the
 * canvas and about nothing below it: both are a `src/main.ts` bundled to one
 * file, loaded by a page in `public/`, sized by the same stylesheet. Keeping
 * that agreement in one place is what makes "add a third web engine" a small
 * job, and it is also what lets the studio's build step be a single rule —
 * copy `public/`, bundle `src/main.ts` next to it — rather than a per-engine
 * recipe.
 */

/**
 * Deliberately short, and node_modules is the first line.
 *
 * A scaffolded game has no node_modules and does not need one (see web.ts), but
 * the moment someone runs `npm install` to get editor types, 40,000 files would
 * otherwise land in the file tree the studio renders and in the diff the gate
 * reads. Ignoring it up front means that install is a private act.
 */
export const webGitignore = `# Present only if you ran npm install — the build does not need it.
node_modules/
# Starframe's build output.
.starframe/
# If you add your own bundler later.
dist/
.DS_Store
`

/**
 * `package.json` — and it is doing three jobs, which is worth naming.
 *
 * 1. It is the engine marker. `starframe.engine` is how the CLI and the studio
 *    both work out what this repo is, the same way `project.godot` does for
 *    Godot. Detection is by file, never by guessing at file extensions.
 * 2. It holds the canvas size, so the Play surface can frame the game at its
 *    real shape instead of stretching it to the panel.
 * 3. It declares the dependency at the version Starframe actually bundles, so
 *    `npm install` — optional, never required — gets you a matching copy with
 *    types rather than whatever is newest today.
 */
export const webPackageJson = (
  engine: 'three' | 'phaser',
  pkg: string,
  width: number,
  height: number,
): string => {
  const version = bundledVersion(pkg)
  return `${JSON.stringify(
    {
      name: SLUG_TOKEN,
      private: true,
      version: '0.1.0',
      type: 'module',
      description: NAME_TOKEN,
      starframe: {
        engine,
        viewport: { width, height },
      },
      dependencies: {
        [pkg]: version ? `^${version}` : '*',
      },
      devDependencies: {
        typescript: '^5.7.0',
      },
      scripts: {
        // Not needed to build or play — Starframe does that. Here because
        // "how do I typecheck this?" should have an answer in the repo.
        typecheck: 'tsc --noEmit',
      },
    },
    null,
    2,
  )}\n`
}

/**
 * Strict, and `noEmit`.
 *
 * Nothing in the build reads this file — esbuild strips types without checking
 * them, which is what keeps a rebuild at a tenth of a second. It is here for the
 * editor, and for `npm run typecheck` on the day you want the stricter answer.
 * `moduleResolution: bundler` because that is what is true: a bundler resolves
 * these imports, not node.
 */
export const webTsconfig = `${JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      lib: ['ES2022', 'DOM', 'DOM.Iterable'],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      noUncheckedIndexedAccess: true,
      verbatimModuleSyntax: true,
    },
    include: ['src'],
  },
  null,
  2,
)}\n`

/**
 * The page.
 *
 * In `public/` rather than at the repo root because the build's rule is "copy
 * public/, then put the bundle beside it" — one rule, no list of special
 * filenames, and a natural home for the textures and audio that arrive later.
 */
export const webIndexHtml = (hud: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${NAME_TOKEN}</title>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <div id="game"></div>
${hud}
    <script type="module" src="./bundle.js"></script>
  </body>
</html>
`

/**
 * The game's own look, not Starframe's.
 *
 * It happens to share a palette with the Godot scaffolds — the same gold player,
 * the same near-black — so that the three engines' first frames read as
 * siblings rather than as three unrelated demos. Change it freely; nothing in
 * the studio reads this file.
 */
export const webStyleCss = `:root {
  color-scheme: dark;
  --ink: #e9e4d9;
  --bg: #0b0c0f;
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  height: 100%;
  overflow: hidden;
  background: var(--bg);
}

#game,
canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* Sits over the canvas, never in the layout — a HUD that reflows the game is a
   HUD that changes the game's aspect ratio when the text gets longer. */
#hud {
  position: fixed;
  top: 18px;
  left: 20px;
  pointer-events: none;
  font: 500 15px/1.4 ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
  color: var(--ink);
  text-shadow: 0 1px 3px rgb(0 0 0 / 0.7);
}
`

/** A short orientation for whoever opens the repo — human or agent. */
export const webReadme = (engine: string, entry: string): string => `# ${NAME_TOKEN}

A ${engine} game, in TypeScript.

## Running it

Press **Build & play** in Starframe. There is nothing to install first — the
studio brings its own copy of ${engine} and its own bundler, so a brand-new game
builds in about a tenth of a second with no \`node_modules\` in sight.

**Run for real** opens the same build in your own browser instead of the
studio's panel, which is where fullscreen, pointer lock, gamepads and devtools
actually behave.

## The shape of it

    public/index.html   the page — copied verbatim into the build
    public/style.css    how the canvas and the HUD are laid out
    ${entry}     the game
    package.json        which engine this is, and the canvas size

Everything in \`public/\` is copied into the build as-is, so that is where
textures, audio and levels-as-data go. \`src/main.ts\` is the entry point by
convention; import whatever you like from beside it.

## If you want editor types

Optional, and it changes nothing about how the game builds:

    npm install

Your copy then takes precedence over Starframe's. Type errors never block a
build — run \`npm run typecheck\` when you want that answer.
`
