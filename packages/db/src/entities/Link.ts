import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * One link. Deliberately shaped as a relational row rather than a nested blob,
 * so a million of them is a query rather than a file nobody can open.
 *
 * `from` and `to` hold REFS, not object ids, and a ref may address anything in
 * the grammar — an object, a card, an asset, a prompt. That is what makes a
 * card able to cite a character and a character able to show which cards are
 * about it, without either module importing the other.
 *
 * Inverses are NEVER stored. `residents` is `resides_in` with the columns
 * swapped at query time, which means there is no forward/reverse consistency
 * bug available to have.
 */
@Entity({ name: 'links' })
@Index(['projectId', 'from', 'relation'])
@Index(['projectId', 'to', 'relation'])
@Index(['projectId', 'from', 'relation', 'to'], { unique: true })
export class Link {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Index()
  @Column({ type: 'text' })
  projectId!: string

  /** Any ref: `character:npc/aldric`, `card:412`, `asset:banner`. */
  @Column({ type: 'text' })
  from!: string

  /** The declared relation key, e.g. `resides_in`. */
  @Column({ type: 'text' })
  relation!: string

  @Column({ type: 'text' })
  to!: string

  /** Declared, typed attributes on the relationship itself. */
  @Column({ type: 'simple-json' })
  attrs!: Record<string, unknown>

  /**
   * How this link came to exist:
   * `prose` — written as `[[ref]]` in a body, re-derived on every save.
   * `field` — the value of a `ref` field, re-derived when the field changes.
   * `authored` — created deliberately with a chosen relation.
   * `bulk` — generated or imported.
   *
   * Derived origins are safe to delete and rebuild; authored ones never are,
   * which is the entire reason this column exists.
   */
  @Column({ type: 'text', default: 'authored' })
  origin!: string

  @Column({ type: 'text' })
  createdAt!: string
}
