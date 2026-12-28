import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
// @ts-expect-error -- @types/node 20 doesn't describe it; Node 24 has it.
import { DatabaseSync } from 'node:sqlite'

// A D1 stand-in for tests, on a real in-memory SQLite, so constraints and updates really run. Only
// what kysely-d1 and `batch` need.

const MIGRATIONS = path.resolve(import.meta.dirname, '../migrations')

interface Sqlite {
  exec(sql: string): void
  prepare(sql: string): { all(...values: unknown[]): Record<string, unknown>[] }
}

export interface TestD1 {
  d1: D1Database
  /** Run SQL directly, past the code under test. */
  query: (sql: string, ...values: unknown[]) => Record<string, unknown>[]
}

/** An empty database with every migration applied. */
export function createTestD1(): TestD1 {
  const sqlite = new DatabaseSync(':memory:') as Sqlite
  for (const file of readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(path.join(MIGRATIONS, file), 'utf8'))
  }
  // As D1 does.
  sqlite.exec('PRAGMA foreign_keys = ON')

  const query = (sql: string, ...values: unknown[]) => sqlite.prepare(sql).all(...values).map(row => ({ ...row }))

  const statement = (sql: string, values: unknown[] = []) => ({
    bind: (...bound: unknown[]) => statement(sql, bound),
    all: async () => ({ results: query(sql, ...values), success: true, meta: { changes: 0 } })
  })

  const d1 = {
    prepare: (sql: string) => statement(sql),
    /** All or nothing, as on D1. */
    batch: async (statements: ReturnType<typeof statement>[]) => {
      sqlite.exec('BEGIN')
      try {
        const results = []
        for (const each of statements) results.push(await each.all())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    }
  } as unknown as D1Database

  return { d1, query }
}
