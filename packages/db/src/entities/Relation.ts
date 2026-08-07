import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export type Cardinality = 'one-to-one' | 'many-to-one' | 'one-to-many' | 'many-to-many'

/**
 * The declared link vocabulary. This is what makes the graph relational rather
 * than a pile of triples: a link whose relation is undeclared is an error, not
 * a shrug.
 *
 * Called Relation rather than Predicate because "predicate" is RDF jargon that
 * costs every reader a translation step and buys nothing back.
 */
@Entity({ name: 'relations' })
@Index(['projectId', 'key'], { unique: true })
export class Relation {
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

  /** Which types may be on the `from` side. Empty means any. */
  @Column({ type: 'simple-json' })
  fromTypes!: string[]

  /** Which types may be on the `to` side. Empty means any. */
  @Column({ type: 'simple-json' })
  toTypes!: string[]

  @Column({ type: 'text', default: 'many-to-many' })
  cardinality!: Cardinality

  @Column({ type: 'text', default: 'user' })
  source!: string

  @Column({ type: 'text' })
  createdAt!: string
}
