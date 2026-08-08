import { Column, Entity, PrimaryColumn } from 'typeorm'

/**
 * NOTE on column types: every @Column declares its type explicitly and no entity
 * relies on `emitDecoratorMetadata`. esbuild (which tsx and the desktop bundle
 * both use) does not emit decorator metadata, so implicit types would silently
 * become `varchar` everywhere. Explicit is also portable: `text`, `integer`,
 * `real` and `simple-json` mean the same thing on SQLite and Postgres.
 */
@Entity({ name: 'projects' })
export class Project {
  @PrimaryColumn({ type: 'text' })
  id!: string

  @Column({ type: 'text' })
  name!: string

  /** The convention version this project was authored against. Refuse-don't-guess. */
  @Column({ type: 'text', default: '0.1.0' })
  schemaVersion!: string

  /** Which modules are installed. A project may have the board and no wiki. */
  @Column({ type: 'simple-json' })
  modules!: string[]

  /** Which template seeded it, for provenance. Null for an empty project. */
  @Column({ type: 'text', nullable: true })
  template!: string | null

  /**
   * Absolute path to the game repo this project is a lens on. Null until linked.
   *
   * Adoption state does NOT live here — it lives in `starframe.json` and
   * `starframe-baseline.json` inside that repo, committed alongside the code they
   * govern. Storing a copy in this database would create a second answer to "how
   * much debt do we have", and the copy would be the one that was wrong.
   */
  @Column({ type: 'text', nullable: true, default: null })
  repoPath!: string | null

  /**
   * `godot` | `unity` | `unreal` | null.
   *
   * A cache of what `starframe.json` says, kept here only so the project list can
   * show it without stat-ing every repo on disk. The repo remains the source of
   * truth — anything that decides behaviour reads the config file, not this.
   */
  @Column({ type: 'text', nullable: true, default: null })
  engine!: string | null

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text' })
  updatedAt!: string
}
