import type { Client } from '@libsql/client'

/** Amostra (sem dados pessoais) do ultimo aviso que o painel nao soube ler. */
export async function up(db: Client) {
  await db.execute(`ALTER TABLE webhook_log ADD COLUMN sample TEXT`).catch((e: any) => {
    if (!String(e?.message || '').toLowerCase().includes('duplicate column')) throw e
  })
}
