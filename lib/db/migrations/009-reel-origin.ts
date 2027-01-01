import type { Client } from '@libsql/client'

/** Endereco publico do painel, para o agendador interno montar o link do video. */
export async function up(db: Client) {
  const columns = await db.execute(`PRAGMA table_info(reel_jobs)`)
  if (!columns.rows.some((c: any) => c.name === 'origin')) await db.execute(`ALTER TABLE reel_jobs ADD COLUMN origin TEXT NOT NULL DEFAULT ''`)
}
