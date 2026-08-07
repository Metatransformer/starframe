import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export type PromptStatus = 'draft' | 'queued' | 'generated' | 'accepted' | 'rejected'

/**
 * The art studio's unit: a composed generation prompt with its lineage intact.
 *
 * The point of storing the PARTS and not just the final string is that a style
 * guide change should be able to re-compose every prompt that used it. A pile
 * of frozen prompt strings cannot do that, which is why every "prompt manager"
 * that stores only the text stops being useful in week three.
 */
@Entity({ name: 'prompts' })
@Index(['projectId', 'objectRef'])
@Index(['projectId', 'slug'], { unique: true })
export class Prompt {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** The link target: `prompt:aldric-concept`. Unique per project, stable. */
  @Column({ type: 'text', default: '' })
  slug!: string

  /** The object this art is FOR. The link back into the graph. */
  @Column({ type: 'text', nullable: true })
  objectRef!: string | null

  @Column({ type: 'text' })
  title!: string

  /** The thing being depicted. Usually pulled from the node, then edited. */
  @Column({ type: 'text', default: '' })
  subject!: string

  /** Ref to an object with the `style-source` trait. Editing it re-composes every prompt that cites it. */
  @Column({ type: 'text', nullable: true })
  styleRef!: string | null

  @Column({ type: 'text', default: '' })
  shot!: string

  @Column({ type: 'text', default: '' })
  lighting!: string

  @Column({ type: 'text', default: '' })
  detail!: string

  @Column({ type: 'text', default: '' })
  negative!: string

  /** Object refs used as image references. Provenance for the generator call. */
  @Column({ type: 'simple-json' })
  referenceRefs!: string[]

  /** The composed string actually sent. Derived, but frozen at send time. */
  @Column({ type: 'text', default: '' })
  composed!: string

  @Column({ type: 'text', default: 'draft' })
  status!: PromptStatus

  @Column({ type: 'text', nullable: true })
  provider!: string | null

  @Column({ type: 'real', default: 0 })
  costUsd!: number

  /** Which role composed it. Attribution for the ledger and the audit. */
  @Column({ type: 'text', default: 'art-director' })
  roleKey!: string

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text' })
  updatedAt!: string
}
