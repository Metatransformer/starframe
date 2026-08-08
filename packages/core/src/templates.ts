import { newId, nowIso, type TypeField } from '@starframe/db'
import type { Ctx } from './context.js'
import { defaultScope } from './scope.js'

export interface TypeDef {
  key: string
  label: string
  labelPlural: string
  /** Nav heading. Presentation only — it grants nothing and gates nothing. */
  group: string
  /** Capabilities this type declares. Modules claim capabilities, not keys. */
  traits: string[]
  glyph: string
  fields: TypeField[]
  /** Markdown a new page starts from. The blank-page problem, solved once. */
  bodyTemplate?: string
}

export interface RelationDef {
  key: string
  label: string
  inverseLabel: string
  fromTypes: string[]
  toTypes: string[]
  cardinality: 'one-to-one' | 'many-to-one' | 'one-to-many' | 'many-to-many'
}

export interface RoleDef {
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
  types: TypeDef[]
  relations: RelationDef[]
  roles: RoleDef[]
  columns: ColumnDef[]
}

const text = (key: string, label: string, help?: string): TypeField => ({
  key,
  label,
  type: 'text',
  help,
})
const str = (key: string, label: string, summary = false): TypeField => ({
  key,
  label,
  type: 'string',
  summary,
})
const pick = (key: string, label: string, options: string[]): TypeField => ({
  key,
  label,
  type: 'select',
  options,
  summary: true,
})
/**
 * A field that points at other pages AND writes a real link.
 *
 * This is the join that makes a typed field and a graph edge the same fact
 * rather than two facts that drift. Filling in "Member of" on a character page
 * puts that character in the faction's member list, with no second step.
 */
const ref = (
  key: string,
  label: string,
  refTypes: string[],
  relation: string,
  many = false,
): TypeField => ({
  key,
  label,
  type: many ? 'reflist' : 'ref',
  refTypes,
  relation,
})

/**
 * The seven roles. Shared across templates because they describe the PERSON,
 * not the genre — a tower-defense dev still has an art director. A template
 * decides which are switched on, and every scope is editable afterwards.
 *
 * `write` is the whole permission story. Nothing else grants access, and a type
 * absent from every role's write list is a type only the owner can edit.
 */
const ALL_ROLES: RoleDef[] = [
  {
    key: 'story',
    label: 'Story Writer',
    glyph: '✒',
    description: 'Lore, characters, factions, texts, dialogue, quests.',
    write: ['character', 'faction', 'place', 'event', 'quest', 'text', 'lore', 'note', 'doc'],
    // `code.read` and no `code.write`: a writer should be able to look at how a
    // quest is actually implemented without being able to change it. This is
    // what `scope.call` is for, and the code tools are the first thing that
    // enforces it.
    call: ['research', 'draft', 'code.read'],
  },
  {
    key: 'level-designer',
    label: 'Level Designer',
    glyph: '⬡',
    description: 'Zones, interiors, towns, dungeons, arenas, encounter layout.',
    write: ['level', 'zone', 'region', 'encounter', 'map', 'wave', 'path', 'note'],
    call: ['voronoi', 'hydrology', 'layout-compile', 'evaluate', 'code.read'],
  },
  {
    key: 'mechanics',
    label: 'Mechanics Designer',
    glyph: '⚙',
    description: 'Combat, economy, progression, balance, systems.',
    write: ['system', 'item', 'weapon', 'ability', 'stat', 'tower', 'enemy', 'loadout', 'note'],
    call: ['sim', 'balance', 'code.read'],
  },
  {
    key: 'art-director',
    label: 'Art Director',
    glyph: '◐',
    description: 'Concept art, models, textures, icons, style guides.',
    write: ['asset', 'prompt', 'moodboard', 'style-guide', 'kit', 'note'],
    call: ['gen-image', 'tripo', 'meshy', 'decimate', 'code.read'],
  },
  {
    key: 'producer',
    label: 'Producer',
    glyph: '▦',
    description: 'What is being built, by whom, at what cost. Routes the board.',
    write: ['card', 'milestone', 'note', 'doc'],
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
    description: 'The game as code. Scripts, scenes, exporters, validators, gates.',
    // `code` is a pseudo-type covering every file in the game repo, checked by
    // the same `assertCanWrite` that guards every page. This is the one seeded
    // role that may change what the game actually does.
    write: ['exporter', 'validator', 'gate', 'note', 'code'],
    call: ['*'],
  },
]

const rolesFor = (keys: string[]): RoleDef[] =>
  ALL_ROLES.filter((r) => keys.includes(r.key)).sort(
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
const CORE_TYPES: TypeDef[] = [
  {
    key: 'note',
    label: 'Note',
    labelPlural: 'Notes',
    group: 'Workspace',
    traits: [],
    glyph: '·',
    fields: [text('summary', 'Summary')],
  },
  {
    key: 'style-guide',
    label: 'Style Guide',
    labelPlural: 'Style Guides',
    group: 'Art',
    // The trait, not the key, is what makes the art studio offer this as a
    // style. Any type an author gives `style-source` works the same way.
    traits: ['style-source', 'visual'],
    glyph: '◑',
    fields: [
      text('directive', 'Directive', 'Appended to every prompt that cites this guide.'),
      str('palette', 'Palette', true),
      str('influences', 'Influences'),
    ],
    bodyTemplate: '## Direction\n\n\n## Do\n\n- \n\n## Do not\n\n- \n',
  },
  {
    key: 'doc',
    label: 'Document',
    labelPlural: 'Documents',
    group: 'Workspace',
    traits: ['narrative'],
    glyph: '▤',
    fields: [
      pick('authority', 'Authority', ['current', 'superseded', 'historical', 'parked']),
      str('owner', 'Owner'),
    ],
    bodyTemplate: '# {{title}}\n\n_Written {{date}}._\n\n## Summary\n\n\n## Detail\n\n',
  },
]

const CORE_RELATIONS: RelationDef[] = [
  {
    key: 'mentions',
    label: 'mentions',
    inverseLabel: 'mentioned by',
    fromTypes: [],
    toTypes: [],
    cardinality: 'many-to-many',
  },
  {
    key: 'references',
    label: 'references',
    inverseLabel: 'referenced by',
    fromTypes: [],
    toTypes: [],
    cardinality: 'many-to-many',
  },
  {
    key: 'related_to',
    label: 'related to',
    inverseLabel: 'related to',
    fromTypes: [],
    toTypes: [],
    cardinality: 'many-to-many',
  },
  {
    key: 'depicts',
    label: 'depicts',
    inverseLabel: 'depicted in',
    fromTypes: [],
    toTypes: [],
    cardinality: 'many-to-many',
  },
]

export const TEMPLATES: Template[] = [
  {
    key: 'blank',
    label: 'Blank',
    description: 'The kernel and nothing else. Declare your own types as you go.',
    modules: ['wiki', 'art', 'board'],
    types: CORE_TYPES,
    relations: CORE_RELATIONS,
    // `technical` is here for a structural reason, not for completeness: it is
    // the only seeded role that may write `code`. Without it a blank project
    // scaffolds a real Godot game that no role in the crew can touch, so the
    // moment you take a role to scope the agent you have locked yourself out of
    // your own game. Blank means "no opinion about your types", not "no engineer".
    roles: rolesFor(['story', 'art-director', 'producer', 'technical']),
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'rpg-world',
    label: 'RPG / Open World',
    description: 'Characters, factions, places, quests, items. The Valenfeld shape.',
    modules: ['wiki', 'art', 'board'],
    types: [
      ...CORE_TYPES,
      {
        key: 'character',
        label: 'Character',
        labelPlural: 'Characters',
        group: 'World',
        traits: ['visual', 'narrative'],
        glyph: '☗',
        fields: [
          str('role', 'Role', true),
          str('race', 'Race', true),
          pick('disposition', 'Disposition', ['friendly', 'neutral', 'hostile']),
          text('appearance', 'Appearance', 'Seeds the art studio subject.'),
          text('motivation', 'Motivation'),
          ref('faction', 'Member of', ['faction'], 'member_of'),
          ref('home', 'Lives in', ['place'], 'resides_in'),
        ],
        bodyTemplate:
          '## Who they are\n\n\n## What they want\n\n\n## How they speak\n\n\n## Connections\n\n- \n',
      },
      {
        key: 'faction',
        label: 'Faction',
        labelPlural: 'Factions',
        group: 'World',
        traits: ['visual', 'narrative'],
        glyph: '⚑',
        fields: [
          text('creed', 'Creed'),
          ref('seat', 'Seat of power', ['place'], 'located_in'),
          ref('rivals', 'Rivals', ['faction'], 'related_to', true),
        ],
        bodyTemplate: '## Creed\n\n\n## Structure\n\n\n## Standing\n\n',
      },
      {
        key: 'place',
        label: 'Place',
        labelPlural: 'Places',
        group: 'World',
        traits: ['visual', 'spatial', 'narrative'],
        glyph: '⌂',
        fields: [
          pick('scale', 'Scale', ['region', 'settlement', 'site', 'interior']),
          str('biome', 'Biome', true),
          text('appearance', 'Appearance'),
          ref('within', 'Within', ['place'], 'located_in'),
        ],
        bodyTemplate: '## First impression\n\n\n## Layout\n\n\n## Who is here\n\n',
      },
      {
        key: 'quest',
        label: 'Quest',
        labelPlural: 'Quests',
        group: 'World',
        traits: ['narrative'],
        glyph: '❖',
        fields: [
          pick('status', 'Status', ['idea', 'outlined', 'written', 'built']),
          text('hook', 'Hook'),
          text('resolution', 'Resolution'),
          ref('giver', 'Given by', ['character'], 'gives_quest'),
        ],
        bodyTemplate: '## Hook\n\n\n## Beats\n\n1. \n\n## Rewards\n\n',
      },
      {
        key: 'item',
        label: 'Item',
        labelPlural: 'Items',
        group: 'Systems',
        traits: ['visual', 'systemic'],
        glyph: '◊',
        fields: [
          pick('rarity', 'Rarity', ['common', 'uncommon', 'rare', 'unique']),
          text('effect', 'Effect'),
          text('appearance', 'Appearance'),
        ],
      },
      {
        key: 'level',
        label: 'Level',
        labelPlural: 'Levels',
        group: 'Levels',
        traits: ['spatial', 'visual'],
        glyph: '⬡',
        fields: [
          pick('form', 'Form', ['zone', 'town', 'dungeon', 'interior']),
          str('biome', 'Biome', true),
          text('intent', 'Design intent'),
          ref('place', 'Depicts', ['place'], 'located_in'),
        ],
        bodyTemplate: '## Design intent\n\n\n## Beats\n\n\n## Encounters\n\n',
      },
    ],
    relations: [
      ...CORE_RELATIONS,
      {
        key: 'resides_in',
        label: 'resides in',
        inverseLabel: 'residents',
        fromTypes: ['character'],
        toTypes: ['place'],
        cardinality: 'many-to-one',
      },
      {
        key: 'member_of',
        label: 'member of',
        inverseLabel: 'members',
        fromTypes: ['character'],
        toTypes: ['faction'],
        cardinality: 'many-to-many',
      },
      {
        key: 'located_in',
        label: 'located in',
        inverseLabel: 'contains',
        fromTypes: ['place', 'level', 'faction'],
        toTypes: ['place'],
        cardinality: 'many-to-one',
      },
      {
        key: 'gives_quest',
        label: 'gives quest',
        inverseLabel: 'given by',
        fromTypes: ['quest'],
        toTypes: ['character'],
        cardinality: 'one-to-many',
      },
    ],
    roles: ALL_ROLES,
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'shooter-arena',
    label: 'Arena Shooter',
    description: 'Maps, weapons, loadouts. Deliberately small — a seam proof, not a pack.',
    modules: ['wiki', 'art', 'board'],
    types: [
      ...CORE_TYPES,
      {
        key: 'map',
        label: 'Map',
        labelPlural: 'Maps',
        group: 'Levels',
        traits: ['spatial', 'visual'],
        glyph: '⬡',
        fields: [
          pick('mode', 'Mode', ['deathmatch', 'ctf', 'domination']),
          str('playerCount', 'Player count', true),
          text('intent', 'Design intent'),
        ],
        bodyTemplate: '## Design intent\n\n\n## Flow\n\n\n## Sightlines\n\n',
      },
      {
        key: 'weapon',
        label: 'Weapon',
        labelPlural: 'Weapons',
        group: 'Systems',
        traits: ['visual', 'systemic'],
        glyph: '⌁',
        fields: [
          pick('archetype', 'Archetype', ['hitscan', 'projectile', 'melee']),
          str('ttk', 'Time to kill', true),
          text('role', 'Role in the sandbox'),
          ref('maps', 'Spawns on', ['map'], 'spawns_on', true),
        ],
      },
      {
        key: 'loadout',
        label: 'Loadout',
        labelPlural: 'Loadouts',
        group: 'Systems',
        traits: ['systemic'],
        glyph: '▣',
        fields: [
          text('summary', 'Summary'),
          ref('weapons', 'Weapons', ['weapon'], 'related_to', true),
        ],
      },
    ],
    relations: [
      ...CORE_RELATIONS,
      {
        key: 'spawns_on',
        label: 'spawns on',
        inverseLabel: 'spawns',
        fromTypes: ['weapon'],
        toTypes: ['map'],
        cardinality: 'many-to-many',
      },
    ],
    roles: rolesFor(['level-designer', 'mechanics', 'art-director', 'producer', 'technical']),
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'platformer',
    label: 'Platformer',
    // Deliberately three types. A platformer is a small vocabulary said
    // precisely: a level, the things in it that kill you, and the verbs you have
    // to answer them with. Anything more is a pack, and this is a seam proof.
    description: 'Levels, hazards, abilities. The shape a side-on game argues in.',
    modules: ['wiki', 'art', 'board'],
    types: [
      ...CORE_TYPES,
      {
        key: 'level',
        label: 'Level',
        labelPlural: 'Levels',
        group: 'Levels',
        traits: ['spatial', 'visual'],
        glyph: '▤',
        fields: [
          str('par', 'Par time', true),
          pick('teaches', 'Teaches', ['nothing new', 'a verb', 'a combination', 'a variation']),
          text('intent', 'Design intent'),
          ref('hazards', 'Hazards', ['hazard'], 'appears_in', true),
        ],
      },
      {
        key: 'hazard',
        label: 'Hazard',
        labelPlural: 'Hazards',
        group: 'Systems',
        traits: ['visual', 'systemic'],
        glyph: '⚠',
        fields: [
          pick('threat', 'Threat', ['contact', 'projectile', 'crush', 'fall', 'timer']),
          // The field that stops a hazard being decoration: if nothing answers
          // it, it is not a hazard, it is a wall.
          ref('answered_by', 'Answered by', ['ability'], 'related_to', true),
          text('tell', 'Tell', 'What warns the player, and how many frames early.'),
        ],
      },
      {
        key: 'ability',
        label: 'Ability',
        labelPlural: 'Abilities',
        group: 'Systems',
        traits: ['systemic'],
        glyph: '⤴',
        fields: [
          str('input', 'Input', true),
          str('cooldown', 'Cooldown', true),
          text('feel', 'Feel', 'Coyote time, buffer window, hang time — the numbers that make it read.'),
        ],
      },
    ],
    relations: [
      ...CORE_RELATIONS,
      {
        key: 'appears_in',
        label: 'appears in',
        inverseLabel: 'contains',
        fromTypes: ['level'],
        toTypes: ['hazard'],
        cardinality: 'many-to-many',
      },
    ],
    roles: rolesFor(['level-designer', 'mechanics', 'art-director', 'producer', 'technical']),
    columns: DEFAULT_COLUMNS,
  },
  {
    key: 'tower-defense',
    label: 'Tower Defense',
    description: 'Towers, waves, paths. Four roles, not seven.',
    modules: ['wiki', 'art', 'board'],
    types: [
      ...CORE_TYPES,
      {
        key: 'tower',
        label: 'Tower',
        labelPlural: 'Towers',
        group: 'Systems',
        traits: ['visual', 'systemic'],
        glyph: '♜',
        fields: [
          pick('damage', 'Damage type', ['physical', 'magic', 'true']),
          str('cost', 'Cost', true),
          text('role', 'Role'),
        ],
      },
      {
        key: 'enemy',
        label: 'Enemy',
        labelPlural: 'Enemies',
        group: 'Systems',
        traits: ['visual', 'systemic'],
        glyph: '☖',
        fields: [
          str('health', 'Health', true),
          str('speed', 'Speed', true),
          text('counter', 'Counterplay'),
        ],
      },
      {
        key: 'wave',
        label: 'Wave',
        labelPlural: 'Waves',
        group: 'Levels',
        traits: ['systemic'],
        glyph: '≋',
        fields: [
          str('index', 'Wave number', true),
          text('composition', 'Composition'),
          ref('enemies', 'Enemies', ['enemy'], 'appears_in', true),
        ],
      },
      {
        key: 'path',
        label: 'Path',
        labelPlural: 'Paths',
        group: 'Levels',
        traits: ['spatial'],
        glyph: '⌇',
        fields: [str('length', 'Length', true), text('intent', 'Design intent')],
      },
    ],
    relations: [
      ...CORE_RELATIONS,
      {
        key: 'appears_in',
        label: 'appears in',
        inverseLabel: 'contains',
        fromTypes: ['wave'],
        toTypes: ['enemy'],
        cardinality: 'many-to-many',
      },
    ],
    roles: rolesFor(['level-designer', 'mechanics', 'art-director', 'producer']),
    columns: DEFAULT_COLUMNS,
  },
]

export const getTemplate = (key: string): Template =>
  TEMPLATES.find((t) => t.key === key) ?? TEMPLATES[0]!

export async function seedProject(ctx: Ctx, projectId: string, template: Template): Promise<void> {
  const now = nowIso()

  await ctx.types.save(
    template.types.map((t, index) =>
      ctx.types.create({
        id: newId('type'),
        projectId,
        key: t.key,
        label: t.label,
        labelPlural: t.labelPlural,
        group: t.group,
        traits: t.traits,
        glyph: t.glyph,
        description: '',
        fields: t.fields,
        bodyTemplate: t.bodyTemplate ?? '',
        position: index,
        source: `template:${template.key}`,
        createdAt: now,
        updatedAt: now,
      }),
    ),
  )

  await ctx.relations.save(
    template.relations.map((r) =>
      ctx.relations.create({
        id: newId('rel'),
        projectId,
        key: r.key,
        label: r.label,
        inverseLabel: r.inverseLabel,
        fromTypes: r.fromTypes,
        toTypes: r.toTypes,
        cardinality: r.cardinality,
        source: `template:${template.key}`,
        createdAt: now,
      }),
    ),
  )

  await ctx.roles.save(
    template.roles.map((r, index) =>
      ctx.roles.create({
        id: newId('role'),
        projectId,
        key: r.key,
        label: r.label,
        glyph: r.glyph,
        description: r.description,
        holderType: 'unassigned',
        holderRef: null,
        status: 'idle',
        currentCardId: null,
        scope: defaultScope(r.write, r.call),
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
