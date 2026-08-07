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

  @Column({ type: 'text' })
  createdAt!: string

  @Column({ type: 'text' })
  updatedAt!: string
}
