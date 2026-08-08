/**
 * What a game template is, with no dependencies of its own.
 *
 * In its own module rather than beside the Godot scaffolds for a boring reason
 * with a sharp edge: `scaffold.ts` collects the templates from every engine, and
 * every engine's file needs this type and these tokens. Left in `scaffold.ts`
 * that is an import cycle, and because the web scaffolds call `webPackageJson()`
 * at module-evaluation time, it is the kind that fails at run time with a
 * temporal-dead-zone error rather than at compile time with a warning.
 */

export interface GameTemplate {
  key: string
  label: string
  /** Which engine this template is for. The picker groups by it. */
  engine: string
  description: string
  /** The graph template seeded alongside it — see core/templates.ts. */
  graphTemplate: string
  /** What you should see the moment it runs. Shown in the UI, and it must be true. */
  firstFrame: string
  files: Record<string, string>
}

/**
 * Placeholders substituted at creation time.
 *
 * Two of them because a game called `Ash & Ember: "The Long Winter"` has to
 * survive being written into three different quoting regimes — a Godot cfg
 * string, a JSON string and an HTML title — and one escaped form cannot be right
 * for all three. `createGame` escapes per file type; the templates just say
 * where the name goes.
 */
export const NAME_TOKEN = '__GAME_NAME__'
/** The directory name: already lowercase, hyphenated and safe as an npm name. */
export const SLUG_TOKEN = '__GAME_SLUG__'
