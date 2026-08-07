import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

export type HolderType = 'human' | 'agent' | 'unassigned'
export type RoleStatus = 'idle' | 'working' | 'blocked' | 'review'

export interface RoleScope {
  /** Type keys this role may read. `["*"]` for all. */
  read: string[]
  /**
   * Type keys this role may write. THE permission fact.
   *
   * Nothing else in the schema controls access. A type does not name the roles
   * that own it, because two places describing one permission is two places
   * that can disagree, and the one the enforcement path does not read is the
   * one that will be wrong.
   */
  write: string[]
  /** Plugin/tool ids this role may invoke. */
  call: string[]
  /** Hard caps, enforced by the host that holds the provider keys. */
  spend: { usdPerCard: number; usdPerDay: number }
}

/**
 * A role, worn by a person or an agent, carrying an enforced scope.
 *
 * The scope is checked in the write path before anything is persisted, so an
 * art-director agent is structurally incapable of editing combat systems rather
 * than merely discouraged from it. Prompts are advice; the writer is the law.
 *
 * This was called Hat, whose own documentation opened by explaining that a hat
 * is a role. A metaphor that needs a translation line in every docstring is
 * costing more than it earns — most of all for the agents reading these routes.
 */
@Entity({ name: 'roles' })
@Index(['projectId', 'key'], { unique: true })
export class Role {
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
  status!: RoleStatus

  /** The card this role is currently on, if any. */
  @Column({ type: 'text', nullable: true })
  currentCardId!: string | null

  @Column({ type: 'simple-json' })
  scope!: RoleScope

  /** The brief handed to an agent taking this role. Markdown. */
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
