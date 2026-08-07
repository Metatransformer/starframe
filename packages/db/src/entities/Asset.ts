import { Column, Entity, Index, PrimaryColumn } from 'typeorm'
import type { Trust } from './GraphNode.js'

export type AssetKind = 'concept' | 'texture' | 'icon' | 'mesh' | 'audio' | 'reference'

/** Everything needed to answer "where did this come from and what did it cost". */
export interface Provenance {
  actor: string
  hatKey: string | null
  promptId: string | null
  provider: string | null
  model: string | null
  plugin: string | null
  pluginVersion: string | null
  costUsd: number
  createdAt: string
}

@Entity({ name: 'assets' })
@Index(['projectId', 'nodeRef'])
export class Asset {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** The node this asset depicts or belongs to. */
  @Column({ type: 'text', nullable: true })
  nodeRef!: string | null

  @Column({ type: 'text' })
  title!: string

  @Column({ type: 'text', default: 'concept' })
  assetKind!: AssetKind

  /** Relative to the project's asset root, or an absolute URL in cloud mode. */
  @Column({ type: 'text' })
  path!: string

  @Column({ type: 'text', nullable: true })
  mimeType!: string | null

  @Column({ type: 'integer', default: 0 })
  bytes!: number

  @Column({ type: 'text', nullable: true })
  promptId!: string | null

  @Column({ type: 'text', default: 'generated' })
  trust!: Trust

  @Column({ type: 'simple-json' })
  provenance!: Provenance

  @Column({ type: 'text' })
  createdAt!: string
}
