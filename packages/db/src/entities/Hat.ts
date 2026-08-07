import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export type HolderType = 'human' | 'agent' | 'unassigned'
export type HatStatus = 'idle' | 'working' | 'blocked' | 'review'

export interface HatScope {
  /** Kind keys this hat may read. `["*"]` for all. */
  read: string[]
  /** Kind keys this hat may write. Enforced in the writer, not in a prompt. */
  write: string[]
  /** Plugin/tool ids this hat may invoke. */
  call: string[]
  /** Hard caps, enforced by the host that holds the provider keys. */
  spend: { usdPerCard: number; usdPerDay: number }
}

/**
 * A hat is a ROLE, worn by a person or an agent, carrying an enforced scope.
 *
 * The scope is checked in the write path before anything is persisted, so an
 * art-director agent is structurally incapable of editing combat systems rather
 * than merely discouraged from it. Prompts are advice; the writer is the law.
 */
@Entity({ name: 'hats' })
@Index(['projectId', 'key'], { unique: true })
export class Hat {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** e.g. `art-director`. */
  @Column({ type: 'text' })
  key!: string

  @Column({ type: 'text' })
  label!: string

  @Column({ type: 'text', default: '◆' })
  glyph!: string

  @Column({ type: 'text' })
  description!: string

  @Column({ type: 'text', default: 'unassigned' })
  holderType!: HolderType

  /** A person's id, or a model id like `claude-opus-5`. */
  @Column({ type: 'text', nullable: true })
  holderRef!: string | null

  @Column({ type: 'text', default: 'idle' })
  status!: HatStatus

  /** The card this hat is currently on, if any. */
  @Column({ type: 'text', nullable: true })
  currentCardId!: string | null

  @Column({ type: 'simple-json' })
  scope!: HatScope

  /** The role brief handed to an agent wearing this hat. Markdown. */
  @Column({ type: 'text', default: '' })
  brief!: string

  /** Rolling spend today, in USD. Written by the ledger, read by the cap check. */
  @Column({ type: 'real', default: 0 })
  spentToday!: number

  /**
   * The UTC day `spentToday` belongs to, `YYYY-MM-DD`.
   *
   * Without it "today" is whenever the row was last touched, so a hat that
   * spent its cap on Monday stays locked out forever. Rolling over on read is
   * what makes the daily cap actually daily, with no scheduled job to run.
   */
  @Column({ type: 'text', default: '' })
  spentDate!: string

  @Column({ type: 'integer', default: 0 })
  position!: number

  @Column({ type: 'integer', default: 1 })
  enabled!: number

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text' })
  updatedAt!: string
}
