import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/** Provenance trust level. Anything above `authored` is fenced as data, never instruction. */
export type Trust = 'authored' | 'generated' | 'imported' | 'community'

/**
 * An object. The universal primitive: a ref, a type, fields, and prose.
 *
 * Named GameObject rather than Object because `Object` is a JavaScript global
 * and nobody should have to disambiguate that at every call site — the same
 * reason this was once called GraphNode. It is an OBJECT everywhere a person or
 * an agent reads: in the UI, in the routes, in the reference grammar.
 */
@Entity({ name: 'objects' })
@Index(['projectId', 'ref'], { unique: true })
export class GameObject {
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
  typeKey!: string

  @Column({ type: 'text' })
  title!: string

  /** Markdown prose. The wiki editor's document. */
  @Column({ type: 'text', default: '' })
  body!: string

  /** Values for the type's declared fields. */
  @Column({ type: 'simple-json' })
  fields!: Record<string, unknown>

  /** Old refs that must keep resolving after a rename. A link never breaks. */
  @Column({ type: 'simple-json' })
  aliases!: string[]

  /**
   * Title, body and every field value, lowercased and flattened, written in the
   * same save as the body it derives from.
   *
   * A denormalized column rather than SQLite FTS5 because the identical query
   * has to run on Postgres. An index that exists on only one of the two drivers
   * would quietly make cloud and local behave differently, and "search works on
   * my laptop" is the worst possible bug in a store abstraction.
   */
  @Column({ type: 'text', default: '' })
  searchText!: string

  /** The asset shown as this object's picture. Null means "the first one". */
  @Column({ type: 'text', nullable: true })
  coverAssetId!: string | null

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
