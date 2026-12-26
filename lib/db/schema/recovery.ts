export const recoverySchema = [
  /* Recuperacao de vendas: cada e-mail mandado para um pedido (step 1-3 = lembretes, 4 = acesso). Um por passo. */
  `CREATE TABLE IF NOT EXISTS recovery_emails (
    order_id     TEXT NOT NULL,
    step         INTEGER NOT NULL,
    dashboard_id TEXT NOT NULL,
    email        TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'sending',  -- sending|sent|skipped
    provider_id  TEXT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (order_id, step)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recovery_dash ON recovery_emails (dashboard_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS recovery_clicks (
    order_id   TEXT NOT NULL,
    step       INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recovery_clicks ON recovery_clicks (order_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS email_optouts (
    email      TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_status_date ON orders (status, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_email ON orders (dashboard_id, lower(customer_email))`,
]
