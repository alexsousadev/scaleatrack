const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scaletrack-refused-'))
process.env.TURSO_DATABASE_URL = `file:${path.join(dir, 't.db')}`
process.env.TURSO_AUTH_TOKEN = ''
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

const { db, initDb } = require('../lib/db/index.ts')
const { buildRange, getAdObjects, getByUtm, getSummary } = require('../lib/metrics.ts')
const { getOffers } = require('../lib/offers/offers.ts')
const { offerDetail } = require('../lib/offers/offer-detail.ts')
const { findOffer } = require('../lib/offers/offer-config.ts')
const { getCreatives } = require('../lib/creatives/creatives.ts')
const { creativeTests } = require('../lib/creatives/creative-tests.ts')
const { handleRpc } = require('../lib/mcp/mcp.ts')
const { cleanRule, matches, ruleSentence } = require('../lib/rules/rule-config.ts')

test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

const TZ = -3
const localDate = (daysAgo = 0) => new Date(Date.now() + TZ * 3600e3 - daysAgo * 864e5).toISOString().slice(0, 10)

async function seed() {
  await initDb()
  const day = localDate(0)
  const twoDaysAgo = localDate(2)
  const fiveDaysAgo = localDate(5)
  const orderAt = new Date(Date.now() - 3600e3).toISOString()

  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES ('d1', 'Op Teste', 'BRL', ?)`, args: [TZ] },
    { sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, enabled, currency) VALUES ('acc1', 'd1', 'meta', 'act_1', 'Conta Principal', 1, 'BRL')` },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES ('off1', 'd1', 'Guia Teste', 'active')` },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES ('off2', 'd1', 'Oferta Sem Gasto', 'active')` },

    // Campanhas e anuncios (c1 com gasto e recusa; c2 sem gasto e so recusa)
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, name, status, effective_status, created_time) VALUES
      ('d1', 'meta', 'campaign', 'c1', 'act_1', NULL, NULL, 'Camp 1', 'ACTIVE', 'ACTIVE', ?),
      ('d1', 'meta', 'adset', 's1', 'act_1', 'c1', NULL, 'Conj 1', 'ACTIVE', 'ACTIVE', ?),
      ('d1', 'meta', 'ad', 'ad1', 'act_1', 'c1', 's1', 'Ad Recusado', 'ACTIVE', 'ACTIVE', ?),
      ('d1', 'meta', 'campaign', 'c2', 'act_1', NULL, NULL, 'Camp Sem Gasto', 'PAUSED', 'PAUSED', ?),
      ('d1', 'meta', 'adset', 's2', 'act_1', 'c2', NULL, 'Conj Sem Gasto', 'PAUSED', 'PAUSED', ?),
      ('d1', 'meta', 'ad', 'ad2', 'act_1', 'c2', 's2', 'Ad Sem Gasto', 'PAUSED', 'PAUSED', ?),
      ('d1', 'meta', 'campaign', 'c_old', 'act_1', NULL, NULL, 'Camp Teste 5d', 'ACTIVE', 'ACTIVE', ?),
      ('d1', 'meta', 'adset', 's_old', 'act_1', 'c_old', NULL, 'Conj Teste 5d', 'ACTIVE', 'ACTIVE', ?),
      ('d1', 'meta', 'ad', 'ad_old', 'act_1', 'c_old', 's_old', 'Criativo 5d', 'ACTIVE', 'ACTIVE', ?)`,
      args: [
        `${twoDaysAgo}T10:00:00-0300`, `${twoDaysAgo}T10:00:00-0300`, `${twoDaysAgo}T10:00:00-0300`,
        `${twoDaysAgo}T10:00:00-0300`, `${twoDaysAgo}T10:00:00-0300`, `${twoDaysAgo}T10:00:00-0300`,
        `${fiveDaysAgo}T10:00:00-0300`, `${fiveDaysAgo}T10:00:00-0300`, `${fiveDaysAgo}T10:00:00-0300`,
      ],
    },
    { sql: `INSERT INTO ad_insights (dashboard_id, platform, account_id, campaign_id, adset_id, ad_id, date, spend_cents, impressions, clicks, link_clicks, reach, initiate_checkouts)
            VALUES ('d1', 'meta', 'act_1', 'c1', 's1', 'ad1', ?, 5000, 1000, 20, 15, 800, 2)`, args: [day] },
    { sql: `INSERT INTO ad_insights (dashboard_id, platform, account_id, campaign_id, adset_id, ad_id, date, spend_cents, impressions, clicks, link_clicks, reach, initiate_checkouts)
            VALUES ('d1', 'meta', 'act_1', 'c_old', 's_old', 'ad_old', ?, 4000, 900, 15, 10, 700, 1)`, args: [localDate(4)] },

    // Pedido principal recusado + bump recusado no ad1 (conta como 1 venda recusada, soma net_cents dos dois)
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, payment_method, currency, gross_cents, net_cents, cost_cents, tax_cents, traffic_source, account_id, campaign_id, adset_id, ad_id, utm_campaign, created_at)
            VALUES ('ord1', 'd1', 'hotmart', 'HP1', 'refused', 'credit_card', 'BRL', 9700, 8000, 500, 200, 'meta', 'act_1', 'c1', 's1', 'ad1', 'Camp 1|c1', ?)`, args: [orderAt] },
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, payment_method, currency, gross_cents, net_cents, traffic_source, account_id, campaign_id, adset_id, ad_id, utm_campaign, parent_id, created_at)
            VALUES ('ord1b', 'd1', 'hotmart', 'HP1B', 'refused', 'credit_card', 'BRL', 2900, 2000, 'meta', 'act_1', 'c1', 's1', 'ad1', 'Camp 1|c1', 'ord1', ?)`, args: [orderAt] },
    // Segunda tentativa recusada no ad1 (total: 2 tentativas principais recusadas no ad1)
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, payment_method, currency, gross_cents, net_cents, traffic_source, account_id, campaign_id, adset_id, ad_id, utm_campaign, created_at)
            VALUES ('ord2', 'd1', 'hotmart', 'HP2', 'refused', 'credit_card', 'BRL', 9700, 7500, 'meta', 'act_1', 'c1', 's1', 'ad1', 'Camp 1|c1', ?)`, args: [orderAt] },
    // Pedido recusado em campanha/anuncio sem gasto
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, payment_method, currency, gross_cents, net_cents, traffic_source, account_id, campaign_id, adset_id, ad_id, utm_campaign, created_at)
            VALUES ('ord3', 'd1', 'hotmart', 'HP3', 'refused', 'credit_card', 'BRL', 5000, 4200, 'meta', 'act_1', 'c2', 's2', 'ad2', 'Camp Sem Gasto|c2', ?)`, args: [orderAt] },
    // Pedido recusado no teste de 5 dias (deve continuar pausar, mas citando recusa)
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, payment_method, currency, gross_cents, net_cents, traffic_source, account_id, campaign_id, adset_id, ad_id, created_at)
            VALUES ('ord4', 'd1', 'hotmart', 'HP4', 'refused', 'credit_card', 'BRL', 9700, 8000, 'meta', 'act_1', 'c_old', 's_old', 'ad_old', ?)`, args: [orderAt] },

    { sql: `INSERT INTO order_items (id, order_id, dashboard_id, product_name, quantity, price_cents, is_bump) VALUES
      ('i1', 'ord1', 'd1', 'Guia Teste', 1, 9700, 0),
      ('i1b', 'ord1b', 'd1', 'Bump Teste', 1, 2900, 1),
      ('i2', 'ord2', 'd1', 'Guia Teste', 1, 9700, 0),
      ('i3', 'ord3', 'd1', 'Oferta Sem Gasto', 1, 5000, 0),
      ('i4', 'ord4', 'd1', 'Guia Teste', 1, 9700, 0)` },
  ], 'write')

  return { day, twoDaysAgo, fiveDaysAgo }
}

let ctx
test.before(async () => {
  ctx = await seed()
})

test('getSummary, getAdObjects e getByUtm contam recusadas sem distorcer financeiro e respeitam order bump', async () => {
  const range = buildRange(localDate(6), localDate(0), TZ)

  const summary = await getSummary('d1', range)
  assert.equal(summary.ordersCount.refused, 4) // ord1 (sem ord1b), ord2, ord3, ord4
  assert.equal(summary.refusedRevenue, 8000 + 2000 + 7500 + 4200 + 8000)
  assert.equal(summary.ordersCount.approved, 0)
  assert.equal(summary.revenue, 0)
  assert.equal(summary.spend, 9000)
  assert.equal(summary.profit, -9000)
  assert.equal(summary.roas, 0)
  assert.equal(summary.cpa, null)
  const cc = summary.approvalByMethod.find((m) => m.method === 'credit_card')
  assert.equal(cc.refused, 4)

  // campaign, adset e ad para c1 (com gasto e bump)
  for (const [level, id] of [['campaign', 'c1'], ['adset', 's1'], ['ad', 'ad1']]) {
    const rows = await getAdObjects('d1', level, range)
    const hit = rows.find((r) => r.id === id)
    assert.ok(hit, `${level} ${id} deveria aparecer`)
    assert.equal(hit.refusedOrders, 2) // ord1 + ord2 (bump ord1b nao soma contagem)
    assert.equal(hit.refusedRevenue, 8000 + 2000 + 7500)
    assert.equal(hit.approvedOrders, 0)
    assert.equal(hit.revenue, 0)
    assert.equal(hit.profit, -5000)
    assert.equal(hit.roas, 0)
    assert.equal(hit.cpa, null)
  }

  // Campanha e anuncio sem gasto mas com pedido recusado aparecem em getAdObjects
  const camps = await getAdObjects('d1', 'campaign', range)
  const c2 = camps.find((r) => r.id === 'c2')
  assert.ok(c2)
  assert.equal(c2.spend, 0)
  assert.equal(c2.refusedOrders, 1)
  assert.equal(c2.refusedRevenue, 4200)

  const ads = await getAdObjects('d1', 'ad', range)
  const ad2 = ads.find((r) => r.id === 'ad2')
  assert.ok(ad2)
  assert.equal(ad2.refusedOrders, 1)

  const utms = await getByUtm('d1', 'utmCampaign', range)
  const u1 = utms.find((r) => r.value === 'Camp 1|c1' && r.objectId === 'c1')
  assert.ok(u1)
  assert.equal(u1.refusedOrders, 2)
  assert.equal(u1.refusedRevenue, 17500)
  assert.equal(u1.revenue, 0)
  assert.equal(u1.profit, -5000)
})

test('getOffers e offerDetail contabilizam recusadas sem entrar em receita/lucro nem em latest', async () => {
  const range = buildRange(localDate(6), localDate(0), TZ)
  const offers = await getOffers('d1', range)
  const all = [...offers.positive, ...offers.negative]

  const off1 = all.find((o) => o.id === 'off1')
  assert.ok(off1)
  assert.equal(off1.refused, 3) // ord1, ord2, ord4
  assert.equal(off1.refusedRevenue, 8000 + 2000 + 7500 + 8000)
  assert.equal(off1.sales, 0)
  assert.equal(off1.revenue, 0)
  assert.equal(off1.profit, -9000)

  const off2 = all.find((o) => o.id === 'off2')
  assert.ok(off2)
  assert.equal(off2.refused, 1)
  assert.equal(off2.refusedRevenue, 4200)
  assert.equal(off2.revenue, 0)
  assert.equal(off2.profit, 0)

  // latest nao inclui pedidos recusados
  assert.equal(offers.latest.length, 0)

  const offer = await findOffer('d1', 'off1')
  const detail = await offerDetail('d1', offer, range)
  assert.equal(detail.result.refused, 3)
  assert.equal(detail.result.revenue, 0)
})

test('getCreatives retorna contagem de recusadas por anuncio', async () => {
  const range = buildRange(localDate(6), localDate(0), TZ)
  const res = await getCreatives('d1', range, TZ, {})
  const ad1 = res.ads.find((a) => a.id === 'ad1')
  assert.ok(ad1)
  assert.equal(ad1.refused, 2)
  assert.equal(ad1.sales, 0)
  const ad2 = res.ads.find((a) => a.id === 'ad2')
  assert.ok(ad2)
  assert.equal(ad2.refused, 1)
})

test('creativeTests protege teste recente (2d) com recusa e cita recusa no teste antigo (5d)', async () => {
  const tests = await creativeTests('d1', TZ, 7)

  const camp2d = tests.campaigns.find((c) => c.id === 'c1')
  assert.ok(camp2d)
  const cr2d = camp2d.creatives.find((x) => x.name === 'Ad Recusado')
  assert.ok(cr2d)
  assert.equal(cr2d.refused, 2)
  assert.equal(cr2d.verdict, 'observar')
  assert.match(cr2d.reason, /2 recusadas/)

  const camp5d = tests.campaigns.find((c) => c.id === 'c_old')
  assert.ok(camp5d)
  const cr5d = camp5d.creatives.find((x) => x.name === 'Criativo 5d')
  assert.ok(cr5d)
  assert.equal(cr5d.refused, 1)
  assert.equal(cr5d.verdict, 'pausar')
  assert.match(cr5d.reason, /1 recusada/)
})

test('MCP expoe recusadas em listar_ofertas, campanhas, criativos, testes e pedidos', async () => {
  const mcpCtx = { dashboardId: 'd1', tokenId: 't1', clientName: 'test', tzOffset: TZ, currency: 'BRL' }
  const call = (name, args = {}) => handleRpc(mcpCtx, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  const rangeArgs = { de: localDate(6), ate: localDate(0) }

  const ofertas = (await call('listar_ofertas', rangeArgs)).result.structuredContent
  assert.equal(ofertas.ofertas.find((o) => o.id === 'off1').recusadas, 3)

  const camps = (await call('campanhas', { nivel: 'ad', ...rangeArgs })).result.structuredContent
  const ad1 = camps.linhas.find((l) => l.id === 'ad1')
  assert.equal(ad1.recusadas, 2)
  assert.equal(ad1.valor_recusado, 175)
  assert.equal(ad1.conta, 'Conta Principal')

  const criativos = (await call('criativos', rangeArgs)).result.structuredContent
  assert.equal(criativos.anuncios.find((a) => a.id === 'ad1').recusadas, 2)

  const testes = (await call('testes', { dias: 7 })).result.structuredContent
  const c1 = testes.campanhas.find((c) => c.id === 'c1')
  assert.equal(c1.criativos[0].recusadas, 2)

  const pedidos = (await call('pedidos', { status: 'refused', ...rangeArgs })).result.structuredContent
  assert.equal(pedidos.pedidos.length, 5)
  const ord1 = pedidos.pedidos.find((p) => p.valor === 80 && p.campanha === 'Camp 1')
  assert.ok(ord1)
  assert.equal(ord1.anuncio, 'Ad Recusado')
  assert.equal(ord1.status, 'refused')
})

test('regras aceitam metrica refused e avaliam corretamente', () => {
  const cfg = cleanRule({
    level: 'campaign',
    action: 'pause',
    period: 'today',
    conditions: [
      { metric: 'spend', op: 'gte', value: 5000 },
      { metric: 'sales', op: 'eq', value: 0 },
      { metric: 'refused', op: 'eq', value: 0 },
    ],
    when: 'interval',
    everyMin: 60,
    maxPerDay: 1,
  })
  assert.equal(typeof cfg, 'object')
  assert.match(ruleSentence(cfg, 'BRL', []), /vendas recusadas = 0/)
  assert.equal(matches(cfg.conditions, { spend: 6000, sales: 0, refused: 0, cpa: null, roas: 0 }), true)
  assert.equal(matches(cfg.conditions, { spend: 6000, sales: 0, refused: 2, cpa: null, roas: 0 }), false)
})

test('getOffers sinaliza oferta ativa e desativada considerando campanhas e anuncios pausados', async () => {
  await initDb()
  const day = localDate(0)
  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES ('d_offer_status', 'Op Status', 'BRL', ?)`, args: [TZ] },
    { sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, enabled, currency) VALUES ('acc_st', 'd_offer_status', 'meta', 'act_st', 'Conta Status', 1, 'BRL')` },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES
      ('off_paused_camps', 'd_offer_status', 'Oferta Camps Pausadas', 'active'),
      ('off_paused_ads', 'd_offer_status', 'Oferta Ads Pausados', 'active'),
      ('off_live_zero_spend', 'd_offer_status', 'Oferta Viva Sem Gasto', 'active')` },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, name, status, effective_status) VALUES
      ('d_offer_status', 'meta', 'campaign', 'c_p1', 'act_st', NULL, NULL, 'Camp Pausada', 'PAUSED', 'PAUSED'),
      ('d_offer_status', 'meta', 'ad', 'a_p1', 'act_st', 'c_p1', 's_p1', 'Ad Pausado', 'PAUSED', 'CAMPAIGN_PAUSED'),
      ('d_offer_status', 'meta', 'campaign', 'c_pa', 'act_st', NULL, NULL, 'Camp Aberta Ads Pausados', 'ACTIVE', 'ACTIVE'),
      ('d_offer_status', 'meta', 'ad', 'a_pa1', 'act_st', 'c_pa', 's_pa', 'Ad Pausado 1', 'PAUSED', 'PAUSED'),
      ('d_offer_status', 'meta', 'ad', 'a_pa2', 'act_st', 'c_pa', 's_pa', 'Ad Pausado 2', 'ACTIVE', 'ADSET_PAUSED'),
      ('d_offer_status', 'meta', 'campaign', 'c_ls_old', 'act_st', NULL, NULL, 'Camp Antiga Pausada', 'PAUSED', 'PAUSED'),
      ('d_offer_status', 'meta', 'campaign', 'c_ls_new', 'act_st', NULL, NULL, 'Camp Nova Ativa', 'ACTIVE', 'ACTIVE'),
      ('d_offer_status', 'meta', 'ad', 'a_ls_new', 'act_st', 'c_ls_new', 's_ls_new', 'Ad Ativo Novo', 'ACTIVE', 'ACTIVE')` },
    { sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) VALUES
      ('d_offer_status', 'c_p1', 'campaign', 'off_paused_camps'),
      ('d_offer_status', 'c_pa', 'campaign', 'off_paused_ads'),
      ('d_offer_status', 'c_ls_old', 'campaign', 'off_live_zero_spend'),
      ('d_offer_status', 'c_ls_new', 'campaign', 'off_live_zero_spend')` },
    { sql: `INSERT INTO ad_insights (dashboard_id, platform, account_id, campaign_id, adset_id, ad_id, date, spend_cents, impressions, clicks, link_clicks, reach, initiate_checkouts) VALUES
      ('d_offer_status', 'meta', 'act_st', 'c_p1', 's_p1', 'a_p1', ?, 1500, 300, 10, 8, 250, 0),
      ('d_offer_status', 'meta', 'act_st', 'c_pa', 's_pa', 'a_pa1', ?, 2000, 400, 12, 9, 300, 0),
      ('d_offer_status', 'meta', 'act_st', 'c_ls_old', 's_ls_old', 'a_ls_old', ?, 1000, 200, 6, 4, 180, 0)`,
      args: [day, day, day],
    },
  ], 'write')

  const res = await getOffers('d_offer_status', buildRange(day, day, TZ))
  const all = [...res.positive, ...res.negative]

  const pausedCamps = all.find((o) => o.id === 'off_paused_camps')
  assert.equal(pausedCamps?.active, false)
  assert.equal(pausedCamps?.activeCampaigns, 0)

  const pausedAds = all.find((o) => o.id === 'off_paused_ads')
  assert.equal(pausedAds?.active, false)
  assert.equal(pausedAds?.activeCampaigns, 0)

  const liveZeroSpend = all.find((o) => o.id === 'off_live_zero_spend')
  assert.equal(liveZeroSpend?.active, true)
  assert.equal(liveZeroSpend?.activeCampaigns, 1)
})
