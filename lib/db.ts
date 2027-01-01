import { ORDER_INTEGRATION_BACKFILL } from './order-integration-backfill'
import { createClient, type InStatement, type ResultSet } from '@libsql/client'
import { createHash, randomBytes } from 'crypto'

const databaseUrl = process.env.TURSO_DATABASE_URL || (process.env.VERCEL ? '' : 'file:local.db')

if (!databaseUrl) {
  throw new Error('TURSO_DATABASE_URL ausente. Configure um banco Turso/libSQL nas variaveis de ambiente da Vercel.')
}

export const db = createClient({
  url: databaseUrl,
  authToken: process.env.TURSO_AUTH_TOKEN,
})

/*
 * O banco fica longe (~200 ms por viagem). Leituras pedidas no mesmo instante vao juntas numa viagem so,
 * e as identicas sao feitas uma vez. Escritas continuam uma a uma, na hora.
 */
type Waiting = { stmt: { sql: string; args: any }; done: ((r: ResultSet) => void)[]; fail: ((e: unknown) => void)[] }
const single = db.execute.bind(db) as (stmt: InStatement) => Promise<ResultSet>
let waiting = new Map<string, Waiting>()

async function flushReads() {
  const all = [...waiting.values()]
  waiting = new Map()
  const alone = (w: Waiting) => single(w.stmt).then((r) => w.done.forEach((f) => f(r)), (e) => w.fail.forEach((f) => f(e)))
  for (let i = 0; i < all.length; i += 30) {
    const group = all.slice(i, i + 30)
    if (group.length === 1) { void alone(group[0]); continue }
    db.batch(group.map((w) => w.stmt), 'read').then(
      (results) => group.forEach((w, k) => w.done.forEach((f) => f(results[k]))),
      // Uma consulta com erro derruba o lote: refaz separado para so ela falhar.
      () => group.forEach((w) => void alone(w)),
    )
  }
}

db.execute = ((input: InStatement | string, args?: any) => {
  const stmt = typeof input === 'string' ? { sql: input, args: args ?? [] } : { sql: input.sql, args: input.args ?? [] }
  if (!/^\s*(SELECT|WITH)\b/i.test(stmt.sql) || /\b(INSERT|UPDATE|DELETE)\s+(INTO|OR|FROM|\w+\s+SET)\b/i.test(stmt.sql)) return single(stmt)
  return new Promise<ResultSet>((done, fail) => {
    if (!waiting.size) setImmediate(flushReads)
    const key = JSON.stringify([stmt.sql, stmt.args], (_, v) => (typeof v === 'bigint' ? `${v}n` : v))
    const same = waiting.get(key)
    if (same) { same.done.push(done); same.fail.push(fail) }
    else waiting.set(key, { stmt, done: [done], fail: [fail] })
  })
}) as typeof db.execute

/** Id curto no mesmo formato que os gateways costumam aceitar em querystring. */
export function newId() {
  return randomBytes(12).toString('hex')
}

const SCHEMA = [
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
  /* Regras automaticas. live = 0: so registra o que faria. started_at: quando foi ligada, para a regra de horario fixo. */
  `CREATE TABLE IF NOT EXISTS rules (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL DEFAULT '',         -- vazio = todas as ofertas
    name         TEXT NOT NULL,
    config       TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 1,
    live         INTEGER NOT NULL DEFAULT 0,
    last_run_at  TEXT,
    last_result  TEXT,
    started_at   TEXT NOT NULL,
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rules_dash ON rules (dashboard_id, enabled)`,
  /* result: done|simulated|skipped|failed. released = 1: a pessoa mexeu depois, a regra nao reativa mais. */
  `CREATE TABLE IF NOT EXISTS rule_runs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id      TEXT NOT NULL,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL DEFAULT '',
    object_id    TEXT NOT NULL,
    object_name  TEXT NOT NULL,
    action       TEXT NOT NULL,
    result       TEXT NOT NULL,
    detail       TEXT NOT NULL DEFAULT '',
    released     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rule_runs_rule ON rule_runs (rule_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_rule_runs_object ON rule_runs (dashboard_id, object_id)`,
  /* Sugestoes da IA (MCP): nada vai para a Meta ate a pessoa aprovar. kind: pause|activate|budget|draft; status: pending|approved|rejected|failed. */
  `CREATE TABLE IF NOT EXISTS ai_suggestions (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    kind         TEXT NOT NULL,
    object_id    TEXT NOT NULL DEFAULT '',
    payload      TEXT NOT NULL DEFAULT '{}',
    reason       TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'pending',
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    decided_at   TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ai_suggestions_dash ON ai_suggestions (dashboard_id, status, created_at)`,
  /* Tentativas de login erradas por IP, para valer em todos os servidores. */
  `CREATE TABLE IF NOT EXISTS login_attempts (
    key      TEXT PRIMARY KEY,
    count    INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  )`,
  /* Campanhas montadas no painel. status: template|draft|partial|publishing|done. result guarda o que ja foi criado na Meta. */
  `CREATE TABLE IF NOT EXISTS launches (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft',
    config       TEXT NOT NULL,
    result       TEXT NOT NULL DEFAULT '{}',
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_launches_dash ON launches (dashboard_id, updated_at)`,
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
  /* Imagem e texto do anuncio. O link da Meta vence em poucos dias: expires_at manda renovar. */
  `CREATE TABLE IF NOT EXISTS ad_media (
    dashboard_id TEXT NOT NULL,
    ad_id        TEXT NOT NULL,
    creative_id  TEXT,
    kind         TEXT,                      -- video|image
    media_key    TEXT,                      -- mesmo video ou imagem em anuncios diferentes
    image        TEXT,
    title        TEXT,
    body         TEXT,
    expires_at   INTEGER NOT NULL,
    PRIMARY KEY (dashboard_id, ad_id)
  )`,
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
  /* Comentarios dos anuncios ja moderados. */
  `CREATE TABLE IF NOT EXISTS ad_comments (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    ad_id        TEXT NOT NULL,
    text         TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL DEFAULT '',
    hidden       INTEGER NOT NULL DEFAULT 0,
    replied      INTEGER NOT NULL DEFAULT 0,
    reason       TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_comments_dash ON ad_comments (dashboard_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS fx_rates (
    base  TEXT NOT NULL,
    quote TEXT NOT NULL,
    date  TEXT NOT NULL,
    rate  REAL NOT NULL,
    PRIMARY KEY (base, quote, date)
  )`,

  /* ---------- Avisos ---------- */
  `CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  /* ---------- Respostas automaticas no direct do Instagram ---------- */
  `CREATE TABLE IF NOT EXISTS ig_accounts (
    dashboard_id TEXT PRIMARY KEY,
    ig_user_id   TEXT NOT NULL UNIQUE,
    username     TEXT NOT NULL DEFAULT '',
    token        TEXT NOT NULL,             -- cifrado (secret-box)
    refreshed_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS dm_automations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    dashboard_id TEXT NOT NULL,
    trigger      TEXT NOT NULL,             -- comment|story|dm
    keyword      TEXT NOT NULL,             -- lista separada por virgula, ou *
    media_id     TEXT NOT NULL DEFAULT '',
    dm           TEXT NOT NULL,
    reply        TEXT NOT NULL DEFAULT '',
    button_title TEXT NOT NULL DEFAULT '',
    button_url   TEXT NOT NULL DEFAULT '',
    typos        INTEGER NOT NULL DEFAULT 0,
    active       INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS dm_events (
    event_id      TEXT PRIMARY KEY,         -- id do comentario ou da mensagem: um envio por evento
    dashboard_id  TEXT NOT NULL,
    automation_id INTEGER NOT NULL,
    from_id       TEXT NOT NULL,
    username      TEXT NOT NULL DEFAULT '',
    text          TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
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
  /* Etiquetas de angulo/formato por criativo. */
  `CREATE TABLE IF NOT EXISTS creative_tags (
    dashboard_id TEXT NOT NULL,
    creative_key TEXT NOT NULL,
    tag          TEXT NOT NULL,
    PRIMARY KEY (dashboard_id, creative_key, tag)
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
  /* Stop-loss global por oferta ou conta. */
  `CREATE TABLE IF NOT EXISTS stop_losses (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    scope        TEXT NOT NULL,
    target_id    TEXT NOT NULL,
    max_loss_cents INTEGER NOT NULL,
    action       TEXT NOT NULL DEFAULT 'pause',
    active       INTEGER NOT NULL DEFAULT 1,
    last_fired_on TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  /* Prazo de liberacao por plataforma/meio para a previsao de caixa. */
  `CREATE TABLE IF NOT EXISTS payout_terms (
    dashboard_id   TEXT NOT NULL,
    platform       TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT '*',
    days           INTEGER NOT NULL,
    PRIMARY KEY (dashboard_id, platform, payment_method)
  )`,
]

let ready: Promise<void> | null = null

async function addColumn(table: string, column: string, type: string) {
  await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).catch((e: any) => {
    const message = String(e?.message || '').toLowerCase()
    if (!message.includes('duplicate column')) throw e
  })
}

/**
 * A Hotmart manda cada order bump como um pedido separado e marca is_order_bump nos dois lados.
 * So o bump traz o codigo do pedido principal: e ele que diz quem e quem.
 */
export async function linkBumps(dashboardId?: string, createdAt?: string) {
  const parentCode = `CASE WHEN json_valid(orders.raw) THEN json_extract(orders.raw, '$.data.purchase.order_bump.parent_purchase_transaction') END`
  if (!dashboardId) {
    // Vendas gravadas antes desta regra tinham o produto principal marcado como bump.
    await db.execute(`UPDATE order_items SET is_bump = 0 WHERE is_bump = 1 AND order_id IN (
      SELECT id FROM orders WHERE ${parentCode} IS NULL
        AND CASE WHEN json_valid(orders.raw) THEN json_extract(orders.raw, '$.data.purchase.order_bump.is_order_bump') END = 1)`)
  }
  await db.execute({
    sql: `UPDATE orders SET parent_id = (
            SELECT p.id FROM orders p WHERE p.dashboard_id = orders.dashboard_id AND p.platform = orders.platform AND p.external_id = ${parentCode})
          WHERE parent_id IS NULL AND ${parentCode} IS NOT NULL
            ${dashboardId ? `AND dashboard_id = ? AND created_at BETWEEN strftime('%Y-%m-%dT%H:%M:%fZ', ?, '-1 day') AND strftime('%Y-%m-%dT%H:%M:%fZ', ?, '+1 day')` : ''}`,
    args: dashboardId ? [dashboardId, createdAt!, createdAt!] : [],
  })
}

async function migrate() {
      try {
        await db.batch(SCHEMA.map((sql) => ({ sql, args: [] })), 'write')
      } catch {
        for (const sql of SCHEMA) await db.execute(sql)
      }
      await addColumn('ad_objects', 'budget_cents', 'INTEGER')
      await addColumn('ad_objects', 'daily_budget_cents', 'INTEGER')
      await addColumn('ad_objects', 'lifetime_budget_cents', 'INTEGER')
      await addColumn('ad_objects', 'budget_remaining_cents', 'INTEGER')
      await addColumn('ad_accounts', 'business_id', 'TEXT')
      await addColumn('ad_accounts', 'business_name', 'TEXT')
      await addColumn('ad_accounts', 'account_status', 'INTEGER')
      // Lance (bid) e estrategia - usados na coluna "Lance" da aba Anuncios.
      await addColumn('ad_objects', 'bid_amount_cents', 'INTEGER')
      await addColumn('ad_objects', 'bid_strategy', 'TEXT')
      await addColumn('ad_objects', 'decision', 'TEXT')
      // Actions da Meta: landing_page_view (Visitas) e initiate_checkout (IC).
      await addColumn('ad_insights', 'landing_page_views', 'INTEGER NOT NULL DEFAULT 0')
      await addColumn('ad_insights', 'initiate_checkouts', 'INTEGER NOT NULL DEFAULT 0')
      // Saldo / Dinheiro em cada conta de anúncio
      await addColumn('ad_accounts', 'balance_cents', 'INTEGER')
      await addColumn('ad_accounts', 'funding_source_label', 'TEXT')
      await addColumn('ad_accounts', 'is_prepay', 'INTEGER NOT NULL DEFAULT 0')
      await addColumn('ad_accounts', 'spend_cap_cents', 'INTEGER')
      await addColumn('ad_accounts', 'amount_spent_cents', 'INTEGER')
      await addColumn('ad_accounts', 'billing_threshold_cents', 'INTEGER DEFAULT 0')
      // Ultimo gasto sincronizado com sucesso: permite recuperar dias perdidos se o sync ficar parado.
      await addColumn('ad_accounts', 'insights_synced_at', 'TEXT')
      /* Moeda em que o gasto desta conta foi gravado. */
      await addColumn('ad_accounts', 'spend_currency', 'TEXT')
      /* Versao dos dados de gasto: ao subir, a conta busca os 90 dias de novo uma vez. */
      // Escolhas do usuario: moeda do gasto no lugar da informada pela Meta e imposto somado a verba.
      await addColumn('ad_accounts', 'spend_currency_set', 'TEXT')
      await addColumn('ad_accounts', 'tax_percent', 'REAL NOT NULL DEFAULT 0')
      await addColumn('ad_accounts', 'insights_version', 'INTEGER NOT NULL DEFAULT 0')
      /* Quando o token da Meta vence (NULL = nao expira ou desconhecido). */
      await addColumn('ad_accounts', 'token_expires_at', 'TEXT')
      await addColumn('ad_insights', 'video_3s', 'INTEGER NOT NULL DEFAULT 0')
      await addColumn('ad_insights', 'thruplays', 'INTEGER NOT NULL DEFAULT 0')
      await addColumn('ad_objects', 'url_tags', 'TEXT')
      // Quando a campanha foi criada na Meta: base da tela de Testes.
      await addColumn('ad_objects', 'created_time', 'TEXT')
      // Pagina de destino (dominio + caminho): liga campanhas novas a oferta das outras com a mesma pagina.
      await addColumn('ad_objects', 'landing', 'TEXT')
      await addColumn('ad_objects', 'creative_id', 'TEXT')
      await addColumn('pixels', 'send_page_view', 'INTEGER NOT NULL DEFAULT 1')
      // 1 = o t.js instala e dispara o pixel no navegador com o mesmo event_id do servidor.
      await addColumn('pixels', 'browser_pixel', 'INTEGER NOT NULL DEFAULT 1')
      // Nulo = pixel geral da operacao / pagina sem oferta.
      await addColumn('pixels', 'offer_id', 'TEXT')
      await addColumn('visits', 'offer_id', 'TEXT')
      // Localizacao e hashes SHA-256 (sem PII crua) para casar venda sem UTM e elevar EMQ.
      await addColumn('visits', 'city', 'TEXT')
      await addColumn('visits', 'state', 'TEXT')
      await addColumn('visits', 'zip', 'TEXT')
      await addColumn('visits', 'email_hash', 'TEXT')
      await addColumn('visits', 'phone_hash', 'TEXT')
      await addColumn('events', 'offer_id', 'TEXT')
      await addColumn('capi_queue', 'event_id', 'TEXT')
      await addColumn('capi_queue', 'next_attempt_at', 'TEXT')
      // A Meta so deduplica por 48h; a Hotmart reenvia a mesma venda dias depois (COMPLETE).
      await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_capi_event ON capi_queue (pixel_id, event_name, event_id)`)
      // Pedidos consultam a fila pelo event_id; linhas antigas so tinham o id dentro do payload.
      await db.execute(`UPDATE OR IGNORE capi_queue SET event_id = json_extract(payload, '$.eventId') WHERE event_id IS NULL AND json_valid(payload)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_capi_event_id ON capi_queue (event_id)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_dash_date ON visits (dashboard_id, created_at)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_fbclid ON visits (dashboard_id, fbclid)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_fbp ON visits (dashboard_id, fbp)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_email_hash ON visits (dashboard_id, email_hash)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_phone_hash ON visits (dashboard_id, phone_hash)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_ip ON visits (dashboard_id, ip, created_at)`)
      // A fila e lida o tempo todo por situacao e horario; a visita, pela sessao.
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_capi_due ON capi_queue (status, next_attempt_at, created_at)`)
      await db.execute(`CREATE INDEX IF NOT EXISTS idx_visits_session ON visits (dashboard_id, visitor_id, session_id, created_at)`)
      await addColumn('offers', 'status', `TEXT NOT NULL DEFAULT 'active'`)
      // Oferta juntada a outra: some das telas e conta na principal.
      await addColumn('offers', 'merged_into', 'TEXT')
      await addColumn('dashboards', 'color', 'TEXT')
      await addColumn('dashboards', 'is_default', 'INTEGER NOT NULL DEFAULT 0')
      await addColumn('orders', 'integration_id', 'TEXT')
      /* Valores do pedido ficam na moeda da operacao; aqui, o que a plataforma pagou antes da conversao. */
      await addColumn('orders', 'original_currency', 'TEXT')
      await addColumn('orders', 'original_net_cents', 'INTEGER')
      /* Venda ligada a um anuncio a mao: guarda a atribuicao anterior, para desfazer. */
      await addColumn('orders', 'manual_link', 'TEXT')
      /* Pedido principal de um order bump. */
      await addColumn('orders', 'parent_id', 'TEXT')
      /* Despesas: categoria e fim da recorrencia mensal. */
      await addColumn('expenses', 'category', `TEXT NOT NULL DEFAULT 'outros'`)
      await addColumn('expenses', 'end_date', 'TEXT')
      /* Moeda da conexao quando a plataforma nao informa. NULL = real. */
      await addColumn('api_tokens', 'currency', 'TEXT')
      await addColumn('webhooks', 'currency', 'TEXT')
      await addColumn('orders', 'integration_name', 'TEXT')
      // O historico continua dizendo qual regra agiu, mesmo depois de excluida.
      await addColumn('rule_runs', 'rule_name', 'TEXT')
      // Teste A/B dos e-mails de recuperacao: variante sorteada por pedido.
      await addColumn('recovery_emails', 'variant', `TEXT NOT NULL DEFAULT 'A'`)
      /* Custos da oferta para break-even: % gateway, % imposto, custo fixo por venda. */
      await addColumn('offers', 'fee_percent', 'REAL')
      await addColumn('offers', 'tax_percent', 'REAL')
      await addColumn('offers', 'unit_cost_cents', 'INTEGER')
      // Reconstrói ad_country quando a PK antiga não inclui dashboard_id (evita sobrescrita entre operações).
      const adCountryCols = (await db.execute(`PRAGMA table_info(ad_country)`)).rows as any[]
      const dashCol = adCountryCols.find((c) => String(c.name) === 'dashboard_id')
      if (dashCol && Number(dashCol.pk) === 0) {
        await db.batch([
          { sql: `DROP TABLE IF EXISTS ad_country_new`, args: [] },
          {
            sql: `CREATE TABLE ad_country_new (
              dashboard_id TEXT NOT NULL,
              ad_account_id TEXT NOT NULL,
              date TEXT NOT NULL,
              country TEXT NOT NULL,
              spend_cents INTEGER NOT NULL DEFAULT 0,
              impressions INTEGER NOT NULL DEFAULT 0,
              clicks INTEGER NOT NULL DEFAULT 0,
              PRIMARY KEY (dashboard_id, ad_account_id, date, country)
            )`,
            args: [],
          },
          {
            sql: `INSERT OR IGNORE INTO ad_country_new (dashboard_id, ad_account_id, date, country, spend_cents, impressions, clicks)
                  SELECT dashboard_id, ad_account_id, date, country, spend_cents, impressions, clicks FROM ad_country`,
            args: [],
          },
          { sql: `DROP TABLE ad_country`, args: [] },
          { sql: `ALTER TABLE ad_country_new RENAME TO ad_country`, args: [] },
          { sql: `CREATE INDEX IF NOT EXISTS idx_ad_country_dash ON ad_country (dashboard_id, date)`, args: [] },
        ], 'write')
      }
}

/**
 * Conferir tabela por tabela custa dezenas de viagens ao banco. Depois da primeira vez, a marca desta versao
 * do esquema resolve com uma so. Mudou SCHEMA ou migrate(), a marca muda e tudo roda de novo.
 */
export function initDb() {
  if (!ready) {
    ready = (async () => {
      const mark = `schema:${createHash('md5').update(SCHEMA.join() + migrate.toString()).digest('hex')}`
      const current = await db.execute({ sql: `SELECT 1 FROM settings WHERE key = ?`, args: [mark] }).catch(() => null)
      if (!current?.rows.length) {
        await migrate()
        // As marcas antigas ficam: painel local e publicado podem estar em versoes diferentes.
        await db.execute({ sql: `INSERT OR REPLACE INTO settings (key, value) VALUES (?, datetime('now'))`, args: [mark] })
      }
      // Manutencao de vendas antigas: nenhuma tela precisa esperar por ela.
      // Roda no maximo a cada 6h (marca em settings), nao a cada instancia nova.
      void (async () => {
        const claim = await db.execute(`INSERT INTO settings (key, value) VALUES ('maintenance:orders', datetime('now'))
          ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE settings.value < datetime('now', '-6 hours')`)
        if (!claim.rowsAffected) return
        await linkBumps()
        await db.execute(ORDER_INTEGRATION_BACKFILL)
        await db.execute(`DELETE FROM page_metrics WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')`)
      })().catch((e) => console.error('Manutencao das vendas:', e?.message))
    })().catch((e) => {
      ready = null
      throw e
    })
  }
  return ready
}

/**
 * Sem login, o app precisa de pelo menos um dashboard pra funcionar.
 * Cria na primeira vez que alguem abre.
 */
export async function ensureDefaultDashboard(): Promise<string> {
  await initDb()
  const r = await db.execute(`SELECT id FROM dashboards ORDER BY created_at LIMIT 1`)
  if (r.rows.length) return String((r.rows[0] as any).id)

  const id = newId()
  await db.execute({ sql: `INSERT INTO dashboards (id, name) VALUES (?, ?)`, args: [id, 'Meu dashboard'] })
  return id
}

/** Valida que o dashboard existe antes de consultar metricas. */
const existing = new Map<string, number>()
/** Lembra por 2 minutos as operacoes que existem: cada visita de pagina perguntava ao banco. */
export async function dashboardExists(id: string): Promise<boolean> {
  if ((existing.get(id) ?? 0) > Date.now()) return true
  await initDb()
  const r = await db.execute({ sql: `SELECT 1 FROM dashboards WHERE id = ? LIMIT 1`, args: [id] })
  if (r.rows.length) { if (existing.size > 500) existing.clear(); existing.set(id, Date.now() + 120e3) }
  return r.rows.length > 0
}

/** Operacao excluida: para de responder como existente na hora, sem esperar o cache vencer. */
export function forgetDashboardExists(id: string) {
  existing.delete(id)
}
