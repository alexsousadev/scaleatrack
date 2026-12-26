export const ordersSchema = [
  /* ---------- Pedidos: a tabela central ---------- */
  `CREATE TABLE IF NOT EXISTS orders (
    id             TEXT PRIMARY KEY,
    dashboard_id   TEXT NOT NULL,
    platform       TEXT NOT NULL,
    external_id    TEXT NOT NULL,
    status         TEXT NOT NULL,           -- waiting_payment|paid|refused|refunded|chargedback
    payment_method TEXT,                    -- credit_card|pix|boleto|paypal|free
    installments   INTEGER,
    is_recurring   INTEGER NOT NULL DEFAULT 0,
    sale_type      TEXT NOT NULL DEFAULT 'producer',

    customer_name    TEXT,
    customer_email   TEXT,
    customer_phone   TEXT,
    customer_doc     TEXT,
    customer_country TEXT,
    customer_ip      TEXT,

    currency          TEXT NOT NULL DEFAULT 'BRL',
    gross_cents       INTEGER NOT NULL DEFAULT 0,  -- pago pelo cliente
    net_cents         INTEGER NOT NULL DEFAULT 0,  -- comissao liquida do produtor
    gateway_fee_cents INTEGER NOT NULL DEFAULT 0,
    tax_cents         INTEGER NOT NULL DEFAULT 0,
    cost_cents        INTEGER NOT NULL DEFAULT 0,  -- custo do produto (cadastro de custos)

    src         TEXT,
    sck         TEXT,
    utm_source  TEXT,
    utm_medium  TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    utm_term    TEXT,

    traffic_source TEXT,                    -- meta|google|tiktok|kwai|organic|other
    account_id  TEXT,
    campaign_id TEXT,
    adset_id    TEXT,
    ad_id       TEXT,

    visitor_id  TEXT,
    fbp         TEXT,
    fbc         TEXT,

    created_at  TEXT NOT NULL,              -- data do pedido (ISO, UTC)
    approved_at TEXT,
    refunded_at TEXT,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
    raw         TEXT,
    UNIQUE (dashboard_id, platform, external_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_dash_date ON orders (dashboard_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_dash_source_date ON orders (dashboard_id, traffic_source, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_dash_account_date ON orders (dashboard_id, account_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_visitor ON orders (dashboard_id, visitor_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_ad ON orders (dashboard_id, ad_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_campaign ON orders (dashboard_id, campaign_id)`,

  `CREATE TABLE IF NOT EXISTS order_items (
    id           TEXT PRIMARY KEY,
    order_id     TEXT NOT NULL,
    dashboard_id TEXT NOT NULL,
    product_id   TEXT,
    product_name TEXT NOT NULL,
    plan_name    TEXT,
    quantity     INTEGER NOT NULL DEFAULT 1,
    price_cents  INTEGER NOT NULL DEFAULT 0,
    is_bump      INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_items_order ON order_items (order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_items_dash ON order_items (dashboard_id, product_name)`,

  /* Custo do produto e imposto, aplicados no calculo de lucro. */
  `CREATE TABLE IF NOT EXISTS product_costs (
    dashboard_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    cost_cents   INTEGER NOT NULL DEFAULT 0,
    tax_percent  REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (dashboard_id, product_name)
  )`,

  /* Despesas fixas/variaveis lancadas manualmente (aparecem no lucro). */
  `CREATE TABLE IF NOT EXISTS expenses (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'fixed', -- fixed (por dia) | one_time
    date         TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_dash_date ON expenses (dashboard_id, date)`,
  `CREATE TABLE IF NOT EXISTS calendar_events (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    title        TEXT NOT NULL,
    date         TEXT NOT NULL,
    end_date     TEXT,
    lead_days    INTEGER NOT NULL DEFAULT 15,
    note         TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_calendar_dash_date ON calendar_events (dashboard_id, date)`,


  /* Prazo de liberacao por plataforma/meio para a previsao de caixa. */
  `CREATE TABLE IF NOT EXISTS payout_terms (
    dashboard_id   TEXT NOT NULL,
    platform       TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT '*',
    days           INTEGER NOT NULL,
    PRIMARY KEY (dashboard_id, platform, payment_method)
  )`,
]
