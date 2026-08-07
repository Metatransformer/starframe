import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * The audit trail. Every write goes through here, which is what makes "what did
 * this agent change while I was asleep" answerable in one query rather than by
 * reading a diff.
 */
@Entity({ name: 'activity' })
@Index(['projectId', 'createdAt'])
export class Activity {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** `human:nick`, `agent:art-director`, `system`. */
  @Column({ type: 'text' })
  actor!: string

  @Column({ type: 'text', nullable: true })
  roleKey!: string | null

  /** `node.create`, `node.update`, `card.claim`, `prompt.compose`, `scope.denied`. */
  @Column({ type: 'text' })
  action!: string

  /** The object ref, card id or prompt id that was acted on. */
  @Column({ type: 'text', nullable: true })
  target!: string | null

  @Column({ type: 'text', nullable: true })
  cardId!: string | null

  @Column({ type: 'simple-json' })
  detail!: Record<string, unknown>

  @Column({ type: 'real', default: 0 })
  costUsd!: number

  @Column({ type: 'text' })
  createdAt!: string
}
