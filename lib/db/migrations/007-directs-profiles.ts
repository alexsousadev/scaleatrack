import type { Client } from '@libsql/client'

/** Conta do Instagram passa a ser de um perfil organico (varias por operacao), e a automacao e do perfil. */
export async function up(db: Client) {
  // A tabela da 006 so aceitava uma conta por operacao; as contas sao reconectadas pelo botao do perfil.
  await db.execute(`DROP TABLE IF EXISTS ig_accounts`)
  await db.execute(`CREATE TABLE ig_accounts (
    profile_id   TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    ig_user_id   TEXT NOT NULL UNIQUE,
    username     TEXT NOT NULL DEFAULT '',
    token        TEXT NOT NULL,
    refreshed_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  await db.execute(`ALTER TABLE dm_automations ADD COLUMN profile_id TEXT NOT NULL DEFAULT ''`).catch((e: any) => {
    if (!String(e?.message || '').toLowerCase().includes('duplicate column')) throw e
  })
}
