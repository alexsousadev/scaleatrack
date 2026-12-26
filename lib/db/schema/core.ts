export const coreSchema = [
  /* Um "dashboard" e o workspace: agrupa pedidos, contas de anuncio e integracoes.
     Da pra ter varios (um por negocio, um por moeda) e trocar no seletor do topo. */
  `CREATE TABLE IF NOT EXISTS dashboards (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    currency    TEXT NOT NULL DEFAULT 'BRL',
    tz_offset   INTEGER NOT NULL DEFAULT -3,
    view_type   TEXT NOT NULL DEFAULT 'Normal',  -- Normal = liquido, Total = bruto
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  )`,


  /* Tentativas de login erradas por IP, para valer em todos os servidores. */
  `CREATE TABLE IF NOT EXISTS login_attempts (
    key      TEXT PRIMARY KEY,
    count    INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  )`,

  /* ---------- Avisos ---------- */
  `CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    dashboard_id TEXT NOT NULL,
    dedupe_key   TEXT NOT NULL,
    kind         TEXT NOT NULL,             -- sale|pending|refund|summary
    title        TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    silent       INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (dashboard_id, dedupe_key)
  )`,

  /* Link somente-leitura: guarda so o hash (sha256) do token; o token em si aparece uma vez, ao gerar. */
  `CREATE TABLE IF NOT EXISTS share_links (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    token_hash   TEXT NOT NULL UNIQUE,
    kind         TEXT NOT NULL,                 -- dre | offer
    month        TEXT NOT NULL,                 -- AAAA-MM
    offer_id     TEXT,
    hide_name    INTEGER NOT NULL DEFAULT 0,
    expires_at   TEXT NOT NULL,
    revoked      INTEGER NOT NULL DEFAULT 0,
    views        INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_share_links_dash ON share_links (dashboard_id, created_at)`,
]
