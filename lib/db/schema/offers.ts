export const offersSchema = [
  /* ---------- Ofertas: produto(s) + pagina + pixel proprio ---------- */
  `CREATE TABLE IF NOT EXISTS offers (
    id                TEXT PRIMARY KEY,
    dashboard_id      TEXT NOT NULL,
    name              TEXT NOT NULL,
    products          TEXT NOT NULL DEFAULT '[]',  -- nomes como chegam no webhook
    page_url          TEXT,                        -- liga as campanhas que levam a esta pagina
    checkout_platform TEXT,
    checkout_links    TEXT NOT NULL DEFAULT '[]',
    done_steps        TEXT NOT NULL DEFAULT '[]',
    created_at        TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_offers_dash ON offers (dashboard_id)`,

  /* Swipe file: referencias guardadas dentro de cada oferta. */
  `CREATE TABLE IF NOT EXISTS offer_refs (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL,
    kind         TEXT NOT NULL,                 -- page | ads_library | hook | idea
    url          TEXT,
    body         TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '[]',
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_offer_refs ON offer_refs (dashboard_id, offer_id)`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint     TEXT PRIMARY KEY,
    subscription TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS ad_country (
    dashboard_id TEXT NOT NULL,
    ad_account_id TEXT NOT NULL,
    date TEXT NOT NULL,
    country TEXT NOT NULL,
    spend_cents INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (dashboard_id, ad_account_id, date, country)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_country_dash ON ad_country (dashboard_id, date)`,
  `CREATE TABLE IF NOT EXISTS sentinel_alerts (
    key     TEXT PRIMARY KEY,
    sent_at INTEGER NOT NULL
  )`,
  /* Diario de bordo: mudancas fora da Meta (VSL, preco, checkout) marcadas nos graficos e no prompt da IA. */
  `CREATE TABLE IF NOT EXISTS offer_notes (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT,
    date         TEXT NOT NULL,
    text         TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_offer_notes ON offer_notes (dashboard_id, offer_id, date)`,
]
