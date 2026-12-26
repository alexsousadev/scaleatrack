export const integrationsSchema = [
  /* ---------- Integracoes ---------- */
  /* MCP: clientes OAuth (Claude, ChatGPT...), codigos de autorizacao, conexoes e chamadas. */
  `CREATE TABLE IF NOT EXISTS mcp_clients (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_codes (
    code         TEXT PRIMARY KEY,
    client_id    TEXT NOT NULL,
    dashboard_id TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    challenge    TEXT NOT NULL,
    expires_at   TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_tokens (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    client_id    TEXT NOT NULL,
    client_name  TEXT NOT NULL,
    access_hash  TEXT NOT NULL UNIQUE,
    refresh_hash TEXT NOT NULL UNIQUE,
    expires_at   TEXT NOT NULL,
    last_used_at TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_calls (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    token_id     TEXT,
    client_name  TEXT NOT NULL,
    tool         TEXT NOT NULL,
    ok           INTEGER NOT NULL,
    ms           INTEGER,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_calls ON mcp_calls (dashboard_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS webhooks (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    platform     TEXT NOT NULL,             -- kirvano|cakto|hotmart|generic
    enabled      INTEGER NOT NULL DEFAULT 1,
    secret       TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS api_tokens (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    platform     TEXT NOT NULL DEFAULT 'API',
    token        TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 1,
    last_used_at TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS pixels (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    type         TEXT NOT NULL DEFAULT 'Meta',
    send_purchase_type TEXT NOT NULL DEFAULT 'paid_sales_only', -- paid_sales_only|paid_and_pending_sales
    send_value_type    TEXT NOT NULL DEFAULT 'commission',      -- commission|gross|no_value
    send_ip_rule       TEXT NOT NULL DEFAULT 'ipv6_fallback_ipv4',
    send_initiate_checkout INTEGER NOT NULL DEFAULT 0,
    ic_detection_type  TEXT,                -- button_text_match|button_css_match|button_url_match
    ic_detection_value TEXT,
    send_lead          INTEGER NOT NULL DEFAULT 0,
    lead_detection_value TEXT,
    send_add_to_cart   INTEGER NOT NULL DEFAULT 0,
    atc_detection_type TEXT,
    atc_detection_value TEXT,
    allowed_domain     TEXT,
    enabled      INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS pixel_targets (
    id         TEXT PRIMARY KEY,
    pixel_id   TEXT NOT NULL,
    platform_pixel_id TEXT NOT NULL,        -- id do pixel na Meta/TikTok
    name       TEXT,
    capi_token TEXT,
    test_code  TEXT
  )`,


  /* O que cada conexao de venda ja enviou: sem isto, nao da para saber se um evento nao chega ou se o painel o descarta. */
  `CREATE TABLE IF NOT EXISTS webhook_log (
    hook_id      TEXT NOT NULL,
    dashboard_id TEXT NOT NULL,
    platform     TEXT NOT NULL,
    event        TEXT NOT NULL,
    result       TEXT NOT NULL,                    -- status da venda, ignored ou error
    total        INTEGER NOT NULL DEFAULT 0,
    last_at      TEXT NOT NULL,
    PRIMARY KEY (hook_id, event)
  )`,

  /* Webhooks de saida (Telegram, Discord, Slack, n8n). */
  `CREATE TABLE IF NOT EXISTS outbound_hooks (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    kind         TEXT NOT NULL,
    name         TEXT,
    url          TEXT NOT NULL,
    chat_id      TEXT,
    events       TEXT NOT NULL DEFAULT '[]',
    active       INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
]
