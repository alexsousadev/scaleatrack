import type { Client } from '@libsql/client'

/** Ids alternativos de cada pedido (checkout, transacao, referencia): ligam o aviso pendente ao pago. */
export async function up(db: Client) {
  await db.execute(`CREATE TABLE IF NOT EXISTS order_aliases (
    dashboard_id TEXT NOT NULL,
    alias        TEXT NOT NULL,
    platform     TEXT NOT NULL,
    external_id  TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (dashboard_id, alias)
  )`)
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_order_aliases_order ON order_aliases (dashboard_id, platform, external_id)`)
}
