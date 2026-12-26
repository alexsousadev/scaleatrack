export const trackingSchema = [
  /* ---------- Tracking (script no site) ---------- */
  `CREATE TABLE IF NOT EXISTS visits (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    visitor_id   TEXT NOT NULL,
    session_id   TEXT NOT NULL,
    landing_url  TEXT,
    referrer     TEXT,
    src          TEXT,
    sck          TEXT,
    utm_source   TEXT,
    utm_medium   TEXT,
    utm_campaign TEXT,
    utm_content  TEXT,
    utm_term     TEXT,
    fbclid       TEXT,
    gclid        TEXT,
    ttclid       TEXT,
    fbp          TEXT,
    fbc          TEXT,
    ip           TEXT,
    user_agent   TEXT,
    country      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits (dashboard_id, visitor_id)`,

  `CREATE TABLE IF NOT EXISTS events (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    visitor_id   TEXT,
    session_id   TEXT,
    type         TEXT NOT NULL,             -- page_view|view_content|add_to_cart|initiate_checkout|lead|purchase
    url          TEXT,
    value_cents  INTEGER NOT NULL DEFAULT 0,
    currency     TEXT,
    event_id     TEXT,                      -- dedupe com o pixel do browser
    payload      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_dash ON events (dashboard_id, type, created_at)`,


  /* Fila de envio server-side (CAPI). Reprocessa em caso de falha. */
  `CREATE TABLE IF NOT EXISTS capi_queue (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    pixel_id     TEXT NOT NULL,
    event_name   TEXT NOT NULL,
    payload      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending', -- pending|sent|failed
    attempts     INTEGER NOT NULL DEFAULT 0,
    last_error   TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at      TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_capi_status ON capi_queue (status, created_at)`,


  /* Paginas fora dos dominios liberados que carregaram o script: possivel clone. Teto de linhas por operacao. */
  `CREATE TABLE IF NOT EXISTS clone_hits (
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL DEFAULT '',
    pixel_id     TEXT NOT NULL DEFAULT '',
    domain       TEXT NOT NULL,
    url          TEXT NOT NULL,
    hits         INTEGER NOT NULL DEFAULT 1,
    first_at     TEXT NOT NULL,
    last_at      TEXT NOT NULL,
    PRIMARY KEY (dashboard_id, domain, url)
  )`,

  /* Metricas leves de pagina enviadas pelo t.js no pagehide. */
  `CREATE TABLE IF NOT EXISTS page_metrics (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT,
    visitor_id   TEXT,
    session_id   TEXT,
    ad_id        TEXT,
    utm_content  TEXT,
    path         TEXT,
    device       TEXT,
    ttfb_ms      INTEGER,
    lcp_ms       INTEGER,
    max_scroll   INTEGER,
    time_ms      INTEGER,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_page_metrics ON page_metrics (dashboard_id, created_at)`,
]
