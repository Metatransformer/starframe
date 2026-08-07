import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export type Cardinality = 'one-to-one' | 'many-to-one' | 'one-to-many' | 'many-to-many'

/**
 * The declared edge vocabulary. This is what makes the graph relational rather
 * than a pile of triples: an edge whose predicate is undeclared is an error,
 * not a shrug.
 */
@Entity({ name: 'predicates' })
@Index(['projectId', 'key'], { unique: true })
export class Predicate {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** e.g. `resides_in`. */
  @Column({ type: 'text' })
  key!: string

  @Column({ type: 'text' })
  label!: string

  /** What the reverse direction is called when displayed. e.g. `residents`. */
  @Column({ type: 'text' })
  inverseLabel!: string

  /** Which kinds may be the subject. Empty means any. */
  @Column({ type: 'simple-json' })
  domain!: string[]

  /** Which kinds may be the object. Empty means any. */
  @Column({ type: 'simple-json' })
  range!: string[]

  @Column({ type: 'text', default: 'many-to-many' })
  cardinality!: Cardinality

  @Column({ type: 'text', default: 'user' })
  source!: string

  @Column({ type: 'text' })
  createdAt!: string
}
