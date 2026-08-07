import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export interface CardGate {
  /** Validator ids that must pass before this card may leave its column. */
  validators: string[]
  /** `auto` closes on green; `human` always waits for a person. */
  accept: 'auto' | 'human'
}

/**
 * A card. The unit of work that roles meet on.
 *
 * Cards carry the four things that make the gauntlet loop controlled rather
 * than open-ended: a reference bar that is real nodes, a declared termination
 * gate, a budget cap, and a named role.
 */
@Entity({ name: 'cards' })
@Index(['projectId', 'columnKey'])
@Index(['projectId', 'roleKey'])
export class Card {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** Human-facing short number, e.g. 412. Unique per project. */
  @Column({ type: 'integer' })
  number!: number

  @Column({ type: 'text' })
  title!: string

  @Column({ type: 'text', default: '' })
  body!: string

  /** Which role is allowed to do this work. */
  @Column({ type: 'text' })
  roleKey!: string

  @Column({ type: 'text' })
  columnKey!: string

  @Column({ type: 'real', default: 0 })
  position!: number

  /** Refs that define "done looks like this". The reference bar — any ref, so a card may cite an object, an asset or another card. */
  @Column({ type: 'simple-json' })
  refs!: string[]

  @Column({ type: 'simple-json' })
  gate!: CardGate

  @Column({ type: 'real', default: 0 })
  budgetUsd!: number

  @Column({ type: 'real', default: 0 })
  spentUsd!: number

  /** Card ids that must finish first. The board's ordering is a graph query. */
  @Column({ type: 'simple-json' })
  blockedBy!: string[]

  /** Set while a role holds the claim lock. Atomic, fail-closed. */
  @Column({ type: 'text', nullable: true })
  claimedBy!: string | null

  @Column({ type: 'text', nullable: true })
  claimedAt!: string | null

  @Column({ type: 'text', default: 'human' })
  createdByActor!: string

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text' })
  updatedAt!: string
}
