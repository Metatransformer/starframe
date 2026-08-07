import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * One edge. Deliberately shaped as a relational row rather than a nested blob,
 * so a million of them is a query rather than a file nobody can open.
 *
 * Inverses are NEVER stored. `residents` is `resides_in` with the columns
 * swapped at query time, which means there is no forward/reverse consistency
 * bug available to have.
 */
@Entity({ name: 'edges' })
@Index(['projectId', 'subject', 'predicate'])
@Index(['projectId', 'object', 'predicate'])
@Index(['projectId', 'subject', 'predicate', 'object'], { unique: true })
export class Edge {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** Node ref, e.g. `character:npc/aldric`. */
  @Column({ type: 'text' })
  subject!: string

  @Column({ type: 'text' })
  predicate!: string

  @Column({ type: 'text' })
  object!: string

  /** Declared, typed attributes on the relationship itself. */
  @Column({ type: 'simple-json' })
  attrs!: Record<string, unknown>

  /** `inline` (authored on the node) or `bulk` (generated or imported). */
  @Column({ type: 'text', default: 'inline' })
  origin!: string

  @Column({ type: 'text' })
  createdAt!: string
}
