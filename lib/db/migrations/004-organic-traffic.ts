import type { Client } from '@libsql/client'

const addColumn = (db: Client, table: string, column: string, type: string) =>
  db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).catch((e: any) => {
    if (!String(e?.message || '').toLowerCase().includes('duplicate column')) throw e
  })

/** Ofertas com trafego organico: tipo de trafego da oferta, links rastreados por canal e a origem organica nas vendas. */
export async function up(db: Client) {
  await addColumn(db, 'offers', 'traffic_mode', `TEXT NOT NULL DEFAULT 'paid'`)
  await addColumn(db, 'orders', 'organic_channel', 'TEXT')
  await addColumn(db, 'orders', 'organic_link_id', 'TEXT')
  await db.execute(`CREATE TABLE IF NOT EXISTS organic_links (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL,
    channel      TEXT NOT NULL,
    placement    TEXT NOT NULL,
    campaign     TEXT NOT NULL,
    slug         TEXT NOT NULL,
    target_url   TEXT NOT NULL,
    clicks       INTEGER NOT NULL DEFAULT 0,
    archived     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_organic_links_slug ON organic_links (slug)`)
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_organic_links_offer ON organic_links (dashboard_id, offer_id)`)
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_orders_organic_link ON orders (dashboard_id, organic_link_id)`)
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_utm_content ON visits (dashboard_id, utm_content)`)
}
