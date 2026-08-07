import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import type { Trust } from './GameObject.js'

/**
 * What an asset IS. Called category rather than kind because `kind` already
 * names the type registry, and one word for two unrelated concepts is how a
 * schema starts lying to the people reading it.
 */
export type AssetCategory = 'concept' | 'texture' | 'icon' | 'mesh' | 'audio' | 'reference'

/** Everything needed to answer "where did this come from and what did it cost". */
export interface Provenance {
  actor: string
  roleKey: string | null
  promptId: string | null
  provider: string | null
  model: string | null
  plugin: string | null
  pluginVersion: string | null
  costUsd: number
  createdAt: string
}

@Entity({ name: 'assets' })
@Index(['projectId', 'objectRef'])
@Index(['projectId', 'slug'], { unique: true })
export class Asset {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** The link target: `asset:aldric-portrait`. Unique per project, stable. */
  @Column({ type: 'text', default: '' })
  slug!: string

  /** The object this asset depicts or belongs to. */
  @Column({ type: 'text', nullable: true })
  objectRef!: string | null

  @Column({ type: 'text' })
  title!: string

  /** Author's caption. Rendered under the image wherever it is embedded. */
  @Column({ type: 'text', default: '' })
  caption!: string

  @Column({ type: 'text', default: 'concept' })
  category!: AssetCategory

  /**
   * The stored filename, relative to the project's asset directory.
   *
   * Never author-supplied text: the server names the file after the asset id,
   * so a title of `../../etc/passwd` is a title and not a path.
   */
  @Column({ type: 'text' })
  path!: string

  @Column({ type: 'text', nullable: true })
  mimeType!: string | null

  @Column({ type: 'integer', default: 0 })
  bytes!: number

  @Column({ type: 'integer', default: 0 })
  width!: number

  @Column({ type: 'integer', default: 0 })
  height!: number

  /** Order within an object's art strip. Position 0 is the cover by default. */
  @Column({ type: 'real', default: 0 })
  position!: number

  @Column({ type: 'text', nullable: true })
  promptId!: string | null

  @Column({ type: 'text', default: 'generated' })
  trust!: Trust

  @Column({ type: 'simple-json' })
  provenance!: Provenance

  @Column({ type: 'text' })
  createdAt!: string
}
