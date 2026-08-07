import { newId, nowIso, type KindField } from '@gamestack/db'
import type { Ctx } from './context.js'
import { defaultScope } from './scope.js'

export interface KindDef {
  key: string
  label: string
  labelPlural: string
  hat: string
  glyph: string
  fields: KindField[]
}

export interface PredicateDef {
  key: string
  label: string
  inverseLabel: string
  domain: string[]
  range: string[]
  cardinality: 'one-to-one' | 'many-to-one' | 'one-to-many' | 'many-to-many'
}

export interface HatDef {
  key: string
  label: string
  glyph: string
  description: string
  write: string[]
  call: string[]
}

export interface ColumnDef {
  key: string
  label: string
  wipLimit?: number
  isReady?: boolean
  isDone?: boolean
}

export interface Template {
  key: string
  label: string
  description: string
  /** Which modules this template switches on. A project may have the board alone. */
  modules: string[]
  kinds: KindDef[]
  predicates: PredicateDef[]
  hats: HatDef[]
  columns: ColumnDef[]
}

const text = (key: string, label: string, help?: string): KindField => ({
  key,
  label,
  type: 'text',
  help,
})
const str = (key: string, label: string): KindField => ({ key, label, type: 'string' })
const pick = (key: string, label: string, options: string[]): KindField => ({
  key,
  label,
  type: 'select',
  options,
})

/**
 * The seven hats. Shared across templates because they describe the PERSON, not
 * the genre — a tower-defense dev still wears an art director hat. A template
 * decides which are switched on, and every scope is editable afterwards.
 */
const ALL_HATS: HatDef[] = [
  {
    key: 'story',
    label: 'Story Writer',
    glyph: '✒',
    description: 'Lore, characters, factions, texts, dialogue, quests.',
    write: ['character', 'faction', 'place', 'event', 'quest', 'text', 'lore', 'note'],
    call: ['research', 'draft'],
  },
  {
    key: 'level-designer',
    label: 'Level Designer',
    glyph: '⬡',
    description: 'Zones, interiors, towns, dungeons, arenas, encounter layout.',
    write: ['level', 'zone', 'region', 'encounter', 'map', 'wave', 'path'],
    call: ['voronoi', 'hydrology', 'layout-compile', 'evaluate'],
  },
  {
    key: 'mechanics',
    label: 'Mechanics Designer',
    glyph: '⚙',
    description: 'Combat, economy, progression, balance, systems.',
    write: ['system', 'item', 'weapon', 'ability', 'stat', 'tower', 'enemy', 'loadout'],
    call: ['sim', 'balance'],
  },
  {
    key: 'art-director',
    label: 'Art Director',
    glyph: '◐',
    description: 'Concept art, models, textures, icons, style guides.',
    write: ['asset', 'prompt', 'moodboard', 'style-guide', 'kit'],
    call: ['gen-image', 'tripo', 'meshy', 'decimate'],
  },
  {
    key: 'producer',
    label: 'Producer',
    glyph: '▦',
    description: 'What is being built, by whom, at what cost. Routes the board.',
    write: ['card', 'milestone', 'note'],
    call: ['*'],
  },
  {
    key: 'marketing',
    label: 'Marketing',
    glyph: '◈',
    description: 'The world as a public artifact. Explorer, capsule, store copy.',
    write: ['post', 'capsule', 'press', 'note'],
    call: ['gen-image', 'publish'],
  },
  {
    key: 'technical',
    label: 'Technical',
    glyph: '⌘',
    description: 'How it reaches an engine. Exporters, validators, gates.',
    write: ['exporter', 'validator', 'gate', 'note'],
    call: ['*'],
  },
]

const hatsFor = (keys: string[]): HatDef[] =>
  ALL_HATS.filter((h) => keys.includes(h.key)).sort(
    (a, b) => keys.indexOf(a.key) - keys.indexOf(b.key),
  )

const DEFAULT_COLUMNS: ColumnDef[] = [
  { key: 'backlog', label: 'Backlog' },
  { key: 'ready', label: 'Ready', isReady: true },
  { key: 'doing', label: 'In progress', wipLimit: 6 },
  { key: 'review', label: 'In review' },
  { key: 'done', label: 'Done', isDone: true },
]

/** Every template gets these. They are about making a game, not about a genre. */
const CORE_KINDS: KindDef[] = [
  {
    key: 'note',
    label: 'Note',
    labelPlural: 'Notes',
    hat: 'story',
    glyph: '·',
    fields: [text('summary', 'Summary')],
  },
  {
    key: 'style-guide',
    label: 'Style Guide',
    labelPlural: 'Style Guides',
    hat: 'art-director',
    glyph: '◑',
    fields: [
      text('directive', 'Directive', 'Appended to every prompt that cites this guide.'),
      str('palette', 'Palette'),
      str('influences', 'Influences'),
    ],
  },
  {
    key: 'doc',
    label: 'Document',
    labelPlural: 'Documents',
    hat: 'producer',
    glyph: '▤',
    fields: [
      pick('authority', 'Authority', ['current', 'superseded', 'historical', 'parked']),
      str('owner', 'Owner'),
    ],
  },
]

const CORE_PREDICATES: PredicateDef[] = [
  {
    key: 'mentions',
    label: 'mentions',
    inverseLabel: 'mentioned by',
    domain: [],
    range: [],
    cardinality: 'many-to-many',
  },
  {
    key: 'related_to',
    label: 'related to',
    inverseLabel: 'related to',
    domain: [],
    range: [],
    cardinality: 'many-to-many',
  },
]

export const TEMPLATES: Template[] = [
  {
    key: 'blank',
    label: 'Blank',
    description: 'The kernel and nothing else. Declare your own kinds as you go.',
    modules: ['wiki', 'art', 'board'],
    kinds: CORE_KINDS,
    predicates: CORE_PREDICATES,
    hats: hatsFor(['story', 'art-director', 'producer']),
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'rpg-world',
    label: 'RPG / Open World',
    description: 'Characters, factions, places, quests, items. The Valenfeld shape.',
    modules: ['wiki', 'art', 'board'],
    kinds: [
      ...CORE_KINDS,
      {
        key: 'character',
        label: 'Character',
        labelPlural: 'Characters',
        hat: 'story',
        glyph: '☗',
        fields: [
          str('role', 'Role'),
          str('race', 'Race'),
          pick('disposition', 'Disposition', ['friendly', 'neutral', 'hostile']),
          text('appearance', 'Appearance', 'Seeds the art studio subject.'),
          text('motivation', 'Motivation'),
        ],
      },
      {
        key: 'faction',
        label: 'Faction',
        labelPlural: 'Factions',
        hat: 'story',
        glyph: '⚑',
        fields: [str('seat', 'Seat of power'), text('creed', 'Creed'), str('rival', 'Rival')],
      },
      {
        key: 'place',
        label: 'Place',
        labelPlural: 'Places',
        hat: 'story',
        glyph: '⌂',
        fields: [
          pick('scale', 'Scale', ['region', 'settlement', 'site', 'interior']),
          str('biome', 'Biome'),
          text('appearance', 'Appearance'),
        ],
      },
      {
        key: 'quest',
        label: 'Quest',
        labelPlural: 'Quests',
        hat: 'story',
        glyph: '❖',
        fields: [
          pick('status', 'Status', ['idea', 'outlined', 'written', 'built']),
          text('hook', 'Hook'),
          text('resolution', 'Resolution'),
        ],
      },
      {
        key: 'item',
        label: 'Item',
        labelPlural: 'Items',
        hat: 'mechanics',
        glyph: '◊',
        fields: [
          pick('rarity', 'Rarity', ['common', 'uncommon', 'rare', 'unique']),
          text('effect', 'Effect'),
        ],
      },
      {
        key: 'level',
        label: 'Level',
        labelPlural: 'Levels',
        hat: 'level-designer',
        glyph: '⬡',
        fields: [
          pick('form', 'Form', ['zone', 'town', 'dungeon', 'interior']),
          str('biome', 'Biome'),
          text('intent', 'Design intent'),
        ],
      },
    ],
    predicates: [
      ...CORE_PREDICATES,
      {
        key: 'resides_in',
        label: 'resides in',
        inverseLabel: 'residents',
        domain: ['character'],
        range: ['place'],
        cardinality: 'many-to-one',
      },
      {
        key: 'member_of',
        label: 'member of',
        inverseLabel: 'members',
        domain: ['character'],
        range: ['faction'],
        cardinality: 'many-to-many',
      },
      {
        key: 'located_in',
        label: 'located in',
        inverseLabel: 'contains',
        domain: ['place', 'level'],
        range: ['place'],
        cardinality: 'many-to-one',
      },
      {
        key: 'gives_quest',
        label: 'gives quest',
        inverseLabel: 'given by',
        domain: ['character'],
        range: ['quest'],
        cardinality: 'one-to-many',
      },
    ],
    hats: ALL_HATS,
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'shooter-arena',
    label: 'Arena Shooter',
    description: 'Maps, weapons, loadouts. Deliberately small — a seam proof, not a pack.',
    modules: ['wiki', 'art', 'board'],
    kinds: [
      ...CORE_KINDS,
      {
        key: 'map',
        label: 'Map',
        labelPlural: 'Maps',
        hat: 'level-designer',
        glyph: '⬡',
        fields: [
          pick('mode', 'Mode', ['deathmatch', 'ctf', 'domination']),
          str('playerCount', 'Player count'),
          text('intent', 'Design intent'),
        ],
      },
      {
        key: 'weapon',
        label: 'Weapon',
        labelPlural: 'Weapons',
        hat: 'mechanics',
        glyph: '⌁',
        fields: [
          pick('archetype', 'Archetype', ['hitscan', 'projectile', 'melee']),
          str('ttk', 'Time to kill'),
          text('role', 'Role in the sandbox'),
        ],
      },
      {
        key: 'loadout',
        label: 'Loadout',
        labelPlural: 'Loadouts',
        hat: 'mechanics',
        glyph: '▣',
        fields: [text('summary', 'Summary')],
      },
    ],
    predicates: [
      ...CORE_PREDICATES,
      {
        key: 'spawns_on',
        label: 'spawns on',
        inverseLabel: 'spawns',
        domain: ['weapon'],
        range: ['map'],
        cardinality: 'many-to-many',
      },
    ],
    hats: hatsFor(['level-designer', 'mechanics', 'art-director', 'producer', 'technical']),
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'tower-defense',
    label: 'Tower Defense',
    description: 'Towers, waves, paths. Four hats, not seven.',
    modules: ['wiki', 'art', 'board'],
    kinds: [
      ...CORE_KINDS,
      {
        key: 'tower',
        label: 'Tower',
        labelPlural: 'Towers',
        hat: 'mechanics',
        glyph: '♜',
        fields: [
          pick('damage', 'Damage type', ['physical', 'magic', 'true']),
          str('cost', 'Cost'),
          text('role', 'Role'),
        ],
      },
      {
        key: 'enemy',
        label: 'Enemy',
        labelPlural: 'Enemies',
        hat: 'mechanics',
        glyph: '☖',
        fields: [str('health', 'Health'), str('speed', 'Speed'), text('counter', 'Counterplay')],
      },
      {
        key: 'wave',
        label: 'Wave',
        labelPlural: 'Waves',
        hat: 'level-designer',
        glyph: '≋',
        fields: [str('index', 'Wave number'), text('composition', 'Composition')],
      },
      {
        key: 'path',
        label: 'Path',
        labelPlural: 'Paths',
        hat: 'level-designer',
        glyph: '⌇',
        fields: [str('length', 'Length'), text('intent', 'Design intent')],
      },
    ],
    predicates: [
      ...CORE_PREDICATES,
      {
        key: 'appears_in',
        label: 'appears in',
        inverseLabel: 'contains',
        domain: ['enemy'],
        range: ['wave'],
        cardinality: 'many-to-many',
      },
    ],
    hats: hatsFor(['level-designer', 'mechanics', 'art-director', 'producer']),
    columns: DEFAULT_COLUMNS,
  },
]

export const getTemplate = (key: string): Template =>
  TEMPLATES.find((t) => t.key === key) ?? TEMPLATES[0]!

export async function seedProject(ctx: Ctx, projectId: string, template: Template): Promise<void> {
  const now = nowIso()

  await ctx.kinds.save(
    template.kinds.map((k) =>
      ctx.kinds.create({
        id: newId('kind'),
        projectId,
        key: k.key,
        label: k.label,
        labelPlural: k.labelPlural,
        hat: k.hat,
        glyph: k.glyph,
        fields: k.fields,
        source: `template:${template.key}`,
        createdAt: now,
      }),
    ),
  )

  await ctx.predicates.save(
    template.predicates.map((p) =>
      ctx.predicates.create({
        id: newId('pred'),
        projectId,
        key: p.key,
        label: p.label,
        inverseLabel: p.inverseLabel,
        domain: p.domain,
        range: p.range,
        cardinality: p.cardinality,
        source: `template:${template.key}`,
        createdAt: now,
      }),
    ),
  )

  await ctx.hats.save(
    template.hats.map((h, index) =>
      ctx.hats.create({
        id: newId('hat'),
        projectId,
        key: h.key,
        label: h.label,
        glyph: h.glyph,
        description: h.description,
        holderType: 'unassigned',
        holderRef: null,
        status: 'idle',
        currentCardId: null,
        scope: defaultScope(h.write, h.call),
        brief: '',
        spentToday: 0,
        position: index,
        enabled: 1,
        createdAt: now,
        updatedAt: now,
      }),
    ),
  )

  await ctx.columns.save(
    template.columns.map((c, index) =>
      ctx.columns.create({
        id: newId('col'),
        projectId,
        key: c.key,
        label: c.label,
        position: index,
        wipLimit: c.wipLimit ?? 0,
        isReady: c.isReady ? 1 : 0,
        isDone: c.isDone ? 1 : 0,
        createdAt: now,
      }),
    ),
  )
}
