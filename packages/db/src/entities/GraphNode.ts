import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/** Provenance trust level. Anything above `authored` is fenced as data, never instruction. */
export type Trust = 'authored' | 'generated' | 'imported' | 'community'

/**
 * A node. The universal primitive: an id, a kind, fields, and prose.
 *
 * Named GraphNode rather than Node because `Node` is a DOM global and a TS
 * maximalist should not have to disambiguate that at every call site.
 */
@Entity({ name: 'nodes' })
@Index(['projectId', 'ref'], { unique: true })
export class GraphNode {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** The grammar id: `character:npc/aldric`. Stable, human-typable, link target. */
  @Column({ type: 'text' })
  ref!: string

  @Index()
  @Column({ type: 'text' })
  kindKey!: string

  @Column({ type: 'text' })
  title!: string

  /** Markdown prose. The wiki editor's document. */
  @Column({ type: 'text', default: '' })
  body!: string

  /** Values for the kind's declared fields. */
  @Column({ type: 'simple-json' })
  fields!: Record<string, unknown>

  /** Old refs that must keep resolving after a rename. A link never breaks. */
  @Column({ type: 'simple-json' })
  aliases!: string[]

  @Column({ type: 'text', default: 'authored' })
  trust!: Trust

  /** Who wrote it: `human:nick`, `agent:art-director`, `import:godot`. */
  @Column({ type: 'text', default: 'human' })
  actor!: string

  /** Deleted-with-backlinks becomes a tombstone so the ref keeps resolving. */
  @Column({ type: 'integer', default: 0 })
  tombstoned!: number

  /** Optimistic concurrency. A write with a stale revision is refused, never merged. */
  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text' })
  updatedAt!: string
}
