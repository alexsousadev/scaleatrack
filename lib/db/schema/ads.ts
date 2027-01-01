export const adsSchema = [
  /* ---------- Contas de anuncio e metricas ---------- */
  `CREATE TABLE IF NOT EXISTS ad_accounts (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    platform     TEXT NOT NULL,             -- meta|google|tiktok|kwai
    profile_id   TEXT,
    profile_name TEXT,
    business_id   TEXT,
    business_name TEXT,
    account_id   TEXT NOT NULL,             -- sem o prefixo act_
    name         TEXT,
    currency     TEXT NOT NULL DEFAULT 'BRL',
    account_status INTEGER,
    access_token TEXT,
    enabled      INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (dashboard_id, platform, account_id)
  )`,

  `CREATE TABLE IF NOT EXISTS ad_objects (
    dashboard_id TEXT NOT NULL,
    platform     TEXT NOT NULL,
    level        TEXT NOT NULL,             -- account|campaign|adset|ad
    object_id    TEXT NOT NULL,
    account_id   TEXT NOT NULL,
    campaign_id  TEXT,
    adset_id     TEXT,
    ad_id        TEXT,
    name         TEXT NOT NULL,
    status       TEXT,
    effective_status TEXT,
    budget_cents INTEGER,
    daily_budget_cents INTEGER,
    lifetime_budget_cents INTEGER,
    budget_remaining_cents INTEGER,
    updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (dashboard_id, platform, level, object_id)
  )`,

  `CREATE TABLE IF NOT EXISTS ad_insights (
    dashboard_id TEXT NOT NULL,
    platform     TEXT NOT NULL,
    date         TEXT NOT NULL,             -- YYYY-MM-DD no fuso do dashboard
    account_id   TEXT NOT NULL,
    campaign_id  TEXT,
    adset_id     TEXT,
    ad_id        TEXT NOT NULL,
    spend_cents  INTEGER NOT NULL DEFAULT 0,
    impressions  INTEGER NOT NULL DEFAULT 0,
    clicks       INTEGER NOT NULL DEFAULT 0,
    link_clicks  INTEGER NOT NULL DEFAULT 0,
    reach        INTEGER NOT NULL DEFAULT 0,
    updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (dashboard_id, platform, ad_id, date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_insights_dash_date ON ad_insights (dashboard_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_insights_dash_account_date ON ad_insights (dashboard_id, account_id, date)`,


  /* Vinculo feito a mao. Campanha vale mais que conta; os dois valem mais que o automatico. */
  `CREATE TABLE IF NOT EXISTS offer_links (
    dashboard_id TEXT NOT NULL,
    object_id    TEXT NOT NULL,
    level        TEXT NOT NULL,             -- account|campaign
    offer_id     TEXT NOT NULL,
    PRIMARY KEY (dashboard_id, object_id)
  )`,
  /* Gasto por hora (fuso da conta de anuncio), ja na moeda da operacao. */
  `CREATE TABLE IF NOT EXISTS ad_hourly (
    dashboard_id TEXT NOT NULL,
    account_id   TEXT NOT NULL,
    campaign_id  TEXT NOT NULL,
    date         TEXT NOT NULL,
    hour         INTEGER NOT NULL,
    spend_cents  INTEGER NOT NULL,
    PRIMARY KEY (dashboard_id, campaign_id, date, hour)
  )`,
]
