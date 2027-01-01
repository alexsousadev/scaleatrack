import type { InStatement, InValue, ResultSet } from '@libsql/client'
import { db } from './client'

export type Args = InValue[]
export type Stmt = { sql: string; args?: Args }

export async function queryRows<T>(sql: string, args: Args = []): Promise<T[]> {
  const r = await db.execute({ sql, args })
  return r.rows as unknown as T[]
}

export async function queryOne<T>(sql: string, args: Args = []): Promise<T | undefined> {
  return (await queryRows<T>(sql, args))[0]
}

export function run(sql: string, args: Args = []): Promise<ResultSet> {
  return db.execute({ sql, args })
}

export function runBatch(stmts: Stmt[]) {
  return db.batch(stmts as InStatement[], 'write')
}

/** Tipa as linhas de um resultado que ja veio de db.execute (a forma real das colunas e do SQL escrito ao lado). */
export function typedRows<T>(r: Pick<ResultSet, 'rows'>): T[] {
  return r.rows as unknown as T[]
}

/** Linha sem forma conhecida: colunas lidas como unknown e convertidas onde se usa (Number, String). */
export type DbRow = Record<string, unknown>
