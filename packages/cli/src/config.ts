import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

export const CONFIG_FILE = 'starframe.json'
export const BASELINE_FILE = 'starframe-baseline.json'

/**
 * The layers Starframe can govern. Every one is independently adoptable: a project
 * may adopt L0 and nothing else, and the lens keeps counting what the rest cost.
 *
 *   L0 CANON   design docs, GDD, system specs
 *   L1 STYLE   art direction                     (not in MVP)
 *   L2 WORLD   lore, characters, places, quests  (not in MVP)
 *   L3 SYSTEMS data-driven content               (not in MVP)
 *   L4 SPACE   biomes, level types               (not in MVP)
 *   L5 ASSETS  concepts, textures, meshes        (not in MVP)
 *   L6 WORK    the board                         (not in MVP)
 *   L7 CODE    where systems live, size budgets
 *   L8 AGENT   CLAUDE.md, skill packs
 */
export const LAYERS = ['canon', 'style', 'world', 'systems', 'space', 'assets', 'work', 'code', 'agent'] as const
export type Layer = (typeof LAYERS)[number]

export const LAYER_LABEL: Record<Layer, string> = {
  canon: 'L0 CANON',
  style: 'L1 STYLE',
  world: 'L2 WORLD',
  systems: 'L3 SYSTEMS',
  space: 'L4 SPACE',
  assets: 'L5 ASSETS',
  work: 'L6 WORK',
  code: 'L7 CODE',
  agent: 'L8 AGENT',
}

/** Layers this MVP can actually evaluate. The rest report as `not implemented`. */
export const MVP_LAYERS: Layer[] = ['canon', 'code', 'agent']

const Structure = z.object({
  /**
   * Where things ALREADY are. Imported by `init`, never imposed.
   *
   * This is the field that keeps compilation safe: Starframe learns that code lives
   * in `scripts/` rather than having an opinion about where it should have gone.
   * Nothing here is ever used to move a file.
   */
  code: z.array(z.string()).default([]),
  docs: z.array(z.string()).default([]),
  world: z.array(z.string()).default([]),
  assets: z.array(z.string()).default([]),
})
export type Structure = z.infer<typeof Structure>

const CanonRules = z.object({
  /** Frontmatter keys every governed doc must carry. */
  requiredFields: z.array(z.string()).default(['authority']),
  /**
   * Shell out to the project's own checker instead of reimplementing it.
   * Valenfeld has `tools/doc_authority.py`, which is better than anything we
   * would write for its corpus and already encodes THE TEETH (`replaces:`).
   */
  externalCheck: z.array(z.string()).nullable().default(null),
  /** Glob depth: `flat` matches doc_authority's DESIGNS.glob("*.md"). */
  recurse: z.boolean().default(false),
})

const CodeRules = z.object({
  /** Source file extension for this engine, e.g. `.gd`. */
  ext: z.string(),
  /** A NEW file over this many lines fails. Existing ones are grandfathered. */
  maxLines: z.number().int().positive().default(500),
  /** A NEW source file outside these roots fails. Existing ones are grandfathered. */
  roots: z.array(z.string()).default([]),
  exclude: z.array(z.string()).default([]),
})

const AgentRules = z.object({
  /** The instruction file that must exist and carry the Starframe section. */
  file: z.string().default('CLAUDE.md'),
  marker: z.string().default('## Starframe'),
})

export const Config = z.object({
  version: z.literal(1),
  project: z.string(),
  engine: z.enum(['godot', 'unity', 'unreal', 'three', 'phaser', 'none']),
  structure: Structure,
  /** Adopted layers. À la carte: anything not listed is simply not governed. */
  adopted: z.array(z.enum(LAYERS)).default([]),
  rules: z.object({
    canon: CanonRules.optional(),
    code: CodeRules.optional(),
    agent: AgentRules.optional(),
  }).default({}),
})
export type Config = z.infer<typeof Config>

export function configPath(root: string): string {
  return join(root, CONFIG_FILE)
}

export function readConfig(root: string): Config | null {
  const p = configPath(root)
  if (!existsSync(p)) return null
  const parsed = Config.safeParse(JSON.parse(readFileSync(p, 'utf8')))
  if (!parsed.success) {
    throw new Error(`${CONFIG_FILE} is invalid:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`)
  }
  return parsed.data
}

export function writeConfig(root: string, cfg: Config): void {
  writeFileSync(configPath(root), JSON.stringify(cfg, null, 2) + '\n')
}
