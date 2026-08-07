import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export interface KindField {
  key: string
  label: string
  type: 'string' | 'text' | 'number' | 'boolean' | 'select' | 'ref' | 'list'
  required?: boolean
  options?: string[]
  /** For `ref` and `list`-of-ref: which kinds may be pointed at. */
  refKinds?: string[]
  help?: string
}

/**
 * The kind registry. This is what makes the framework genre-free: the kernel
 * knows that things have kinds and that kinds declare fields. It does not know
 * what a character is. `character` is a row installed by a template.
 */
@Entity({ name: 'kinds' })
@Index(['projectId', 'key'], { unique: true })
export class Kind {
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

  /** Which hat owns this kind. Drives the permission scope and the nav grouping. */
  @Column({ type: 'text', default: 'story' })
  hat!: string

  /** A short glyph shown in lists. Text, not an icon font, so packs can ship one. */
  @Column({ type: 'text', default: '◆' })
  glyph!: string

  @Column({ type: 'simple-json' })
  fields!: KindField[]

  /** Where this kind came from: `template:rpg-world`, `user`, `plugin:x`. */
  @Column({ type: 'text', default: 'user' })
  source!: string

  @Column({ type: 'text' })
  createdAt!: string
}
