import type { Client } from '@libsql/client'
import { addColumns, postStatements, rebuildAdCountry, SCHEMA } from '../schema'

/** Esquema completo ate aqui. Idempotente: bancos que ja o tinham (sem schema_migrations) passam sem mudar nada. */
export async function up(db: Client) {
  try {
    await db.batch(SCHEMA.map((sql) => ({ sql, args: [] })), 'write')
  } catch {
    for (const sql of SCHEMA) await db.execute(sql)
  }
  for (const [table, column, type] of addColumns) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).catch((e: any) => {
      if (!String(e?.message || '').toLowerCase().includes('duplicate column')) throw e
    })
  }
  for (const sql of postStatements) await db.execute(sql)
  await rebuildAdCountry(db)
}
