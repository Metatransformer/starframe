import 'reflect-metadata'

export * from './dataSource.js'
export * from './entities/Activity.js'
export * from './entities/Asset.js'
export * from './entities/BoardColumn.js'
export * from './entities/Card.js'
export * from './entities/Edge.js'
export * from './entities/GraphNode.js'
export * from './entities/Hat.js'
export * from './entities/Kind.js'
export * from './entities/Predicate.js'
export * from './entities/Project.js'
export * from './entities/Prompt.js'

/** Sortable, readable, collision-safe enough for a single-project graph. */
export function newId(prefix: string): string {
  const time = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 10)
  return `${prefix}_${time}${rand}`
}

export const nowIso = (): string => new Date().toISOString()

/** `Aldric the Grey` → `aldric-the-grey`. Used to build refs. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}
