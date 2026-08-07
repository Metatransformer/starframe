import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * The field vocabulary a type may declare.
 *
 * `ref` and `reflist` are what make a schema more than a form: a typed pointer
 * at another object, constrained to named types, that participates in the graph
 * exactly like a `[[link]]` does. `list` means a list of plain strings.
 */
export type TypeFieldType =
  | 'string'
  | 'text'
  | 'markdown'
  | 'number'
  | 'boolean'
  | 'select'
  | 'multiselect'
  | 'ref'
  | 'reflist'
  | 'list'
  | 'url'
  | 'date'
  | 'color'
  | 'image'

export interface TypeField {
  key: string
  label: string
  type: TypeFieldType
  required?: boolean
  options?: string[]
  /** For `ref` and `reflist`: which types may be pointed at. Empty means any. */
  refTypes?: string[]
  /**
   * For `ref` and `reflist`: writing this field also writes a real link with
   * this relation, so a typed field and an authored link are the same fact
   * stored once rather than two facts that can disagree.
   */
  relation?: string
  help?: string
  /** Shown beside the title in list views. At most two per type are used. */
  summary?: boolean
}

/**
 * WHAT A TYPE IS FOR — the seam modules connect through.
 *
 * The framework promises that "modules connect through declared types and
 * links, never through imports". That promise is only kept if a module can
 * find what it needs WITHOUT naming a specific type: the art studio used to
 * reach into the graph with `kindKey === 'style-guide'`, a string literal
 * naming one type, which is import-coupling wearing a disguise — rename that
 * type and the art studio silently stops working.
 *
 * So a type declares CAPABILITIES and a module claims capabilities. A type
 * never names a module; a module never names a type. Declare a `mech` type
 * with `visual` and the art studio picks it up with no code change.
 */
export const TRAITS: Array<{ key: string; label: string; what: string }> = [
  {
    key: 'visual',
    label: 'Has a look',
    what: 'The art studio offers to concept it, and its page shows an art strip.',
  },
  {
    key: 'style-source',
    label: 'Defines art direction',
    what: 'Prompts can bind to it as a style, and editing it re-composes them.',
  },
  {
    key: 'spatial',
    label: 'Occupies space',
    what: 'Map and level surfaces claim it.',
  },
  {
    key: 'systemic',
    label: 'Carries tunable numbers',
    what: 'Balance and simulation surfaces claim it.',
  },
  {
    key: 'narrative',
    label: 'Carries story',
    what: 'Writing surfaces and exporters treat its prose as authored text.',
  },
]

/**
 * The type registry. This is what makes the framework genre-free: the kernel
 * knows that objects have types and that types declare fields. It does not know
 * what a character is. `character` is a row, and rows are editable.
 */
@Entity({ name: 'types' })
@Index(['projectId', 'key'], { unique: true })
export class ObjectType {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** e.g. `character`, `place`, `weapon`, `tower`, `wave`. */
  @Column({ type: 'text' })
  key!: string

  @Column({ type: 'text' })
  label!: string

  /** Plural form, for nav and headings. Authors should not see "2 character". */
  @Column({ type: 'text' })
  labelPlural!: string

  /**
   * A nav heading: `World`, `Systems`, `Art`. Purely organizational.
   *
   * This used to be `hat`, which answered "who may write this" and "where does
   * this appear" with one field and got both wrong. Permission is
   * `Role.scope.write` and only that — it is what the enforcement path actually
   * reads, so anything else claiming to control access is a second source of
   * truth waiting to disagree with the first. Grouping is a label. Access is a
   * scope. Engagement is a trait. Three questions, three fields.
   */
  @Column({ type: 'text', default: 'World' })
  group!: string

  /** Capability declarations. See TRAITS above. */
  @Column({ type: 'simple-json' })
  traits!: string[]

  /** A short glyph shown in lists. Text, not an icon font, so packs can ship one. */
  @Column({ type: 'text', default: '◆' })
  glyph!: string

  /** What this type is for, in the author's own words. Shown in the picker. */
  @Column({ type: 'text', default: '' })
  description!: string

  @Column({ type: 'simple-json' })
  fields!: TypeField[]

  /**
   * The markdown skeleton a new object of this type starts from.
   *
   * `{{title}}` and `{{field.key}}` interpolate. This is the difference between
   * "here is an empty box" and "here is the shape a character page takes in
   * this project" — and it is the same shape whether a human or an agent
   * creates the page, which is the only way generated pages stay consistent.
   */
  @Column({ type: 'text', default: '' })
  bodyTemplate!: string

  /** Sort order in the wiki nav. Authors care about grouping, not alphabet. */
  @Column({ type: 'integer', default: 0 })
  position!: number

  /** Where this type came from: `template:rpg-world`, `user`, `plugin:x`. */
  @Column({ type: 'text', default: 'user' })
  source!: string

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text', default: '' })
  updatedAt!: string
}
