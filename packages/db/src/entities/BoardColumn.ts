import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * Board columns are DATA, not an enum. Nothing hardcodes
 * Backlog/Ready/In progress, because that is a workflow opinion and the
 * framework is not supposed to have one.
 */
@Entity({ name: 'board_columns' })
@Index(['projectId', 'key'], { unique: true })
export class BoardColumn {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  @Column({ type: 'text' })
  key!: string

  @Column({ type: 'text' })
  label!: string

  @Column({ type: 'integer', default: 0 })
  position!: number

  /** Work-in-progress limit. 0 means none. */
  @Column({ type: 'integer', default: 0 })
  wipLimit!: number

  /** Cards here are claimable by an agent asking `board.next`. */
  @Column({ type: 'integer', default: 0 })
  isReady!: number

  /** Cards here are finished. Used for burn-down and the completeness lens. */
  @Column({ type: 'integer', default: 0 })
  isDone!: number

  @Column({ type: 'text' })
  createdAt!: string
}
