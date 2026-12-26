const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scaletrack-'))
process.env.TURSO_DATABASE_URL = `file:${path.join(dir, 't.db')}`
process.env.TURSO_AUTH_TOKEN = ''
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)
const { db, initDb } = require('../lib/db/index.ts')
const { ingestOrder } = require('../lib/orders/orders.ts')
test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

const send = (status, extra = {}) => ingestOrder('d1', 'hotmart', {
  externalId: 'T1', status, currency: 'BRL', grossCents: 2000, netCents: 1500, createdAt: '2026-12-10T12:00:00.000Z',
  items: [{ productName: 'Guia', priceCents: 2000 }], ...extra,
}, {})
const read = async (id = 'T1') => (await db.execute({ sql: 'SELECT * FROM orders WHERE external_id = ?', args: [id] })).rows[0]

test('Late webhooks do not downgrade a sale', async () => {
  await initDb()
  await db.execute(`INSERT INTO dashboards (id, name) VALUES ('d1', 'Teste')`)
  await send('waiting_payment')
  assert.equal((await send('paid')).stale, false)
  assert.equal((await send('waiting_payment', { netCents: 2000 })).stale, true)
  assert.deepEqual([(await read()).status, Number((await read()).net_cents)], ['paid', 1500])
  await send('refunded')
  await send('paid')
  assert.equal((await read()).status, 'refunded')
  await send('chargedback')
  await send('paid')
  assert.equal((await read()).status, 'paid')
})

test('Unreplaced ad macros fall back to the visit', async () => {
  await db.execute(`INSERT INTO visits (id, dashboard_id, visitor_id, session_id, utm_source, utm_campaign, created_at)
                    VALUES ('v1', 'd1', 'vis1', 's1', 'FB', 'CT1|120249776471110320', '2026-12-10T11:00:00.000Z')`)
  await send('paid', { externalId: 'T2', visitorId: 'vis1', utms: { utm_source: 'FB', utm_campaign: '{{campaign.name}}|{{campaign.id}}' } })
  const order = await read('T2')
  assert.equal(order.campaign_id, '120249776471110320')
  assert.equal(order.traffic_source, 'meta')
})

test('A sale stored in the buyer currency is repaired once', async () => {
  const { repairCurrency } = require('../lib/orders/orders.ts')
  const raw = { event: 'PURCHASE_APPROVED', data: { product: { name: 'Hidroponia' }, commissions: [
    { source: 'MARKETPLACE', currency_value: 'USD', value: 1.09 },
    { source: 'PRODUCER', currency_value: 'USD', value: 8.87, currency_conversion: { converted_value: 51.21, converted_to_currency: 'BRL', conversion_rate: 5.772976 } },
  ], purchase: { transaction: 'MX', status: 'APPROVED', order_date: 1792080000000, price: { value: 209, currency_value: 'MXN' } } } }
  await send('paid', { externalId: 'MX' })
  await db.execute({ sql: `UPDATE orders SET currency = 'MXN', net_cents = 887, gross_cents = 20900, original_currency = NULL, raw = ? WHERE external_id = 'MX'`, args: [JSON.stringify(raw)] })
  assert.equal(await repairCurrency('d1'), 1)
  const o = await read('MX')
  assert.deepEqual([o.currency, Number(o.net_cents), o.original_currency, Number(o.original_net_cents)], ['BRL', 5121, 'USD', 887])
  assert.equal(await repairCurrency('d1'), 0)
})

test('Merged offers answer as the main one and can be split', async () => {
  const { listOffers, findOffer, offerOfProduct } = require('../lib/offers/offer-config.ts')
  await db.execute(`INSERT INTO offers (id, dashboard_id, name, merged_into) VALUES ('o1', 'd1', '+100 Actividades', NULL), ('o2', 'd1', '+300 Actividades', 'o1')`)
  let offers = await listOffers('d1')
  assert.deepEqual(offers.map((o) => o.id), ['o1'])
  assert.equal(offerOfProduct(offers, '+300 Actividades + BONO').id, 'o1')
  assert.equal((await findOffer('d1', 'o2')).id, 'o1')
  await db.execute(`UPDATE offers SET merged_into = NULL WHERE id = 'o2'`)
  require('../lib/offers/offers-cache.ts').invalidateOffers('d1')
  offers = await listOffers('d1')
  assert.equal(offerOfProduct(offers, '+300 Actividades + BONO').id, 'o2')
})

test('A sale without tracking can be linked to an ad, kept on resend, and undone', async () => {
  const { linkSale, unlinkSale } = require('../lib/orders/sale-link.ts')
  await db.execute(`INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, name, status, effective_status) VALUES
    ('d1', 'meta', 'campaign', 'c1', 'a1', NULL, NULL, 'C1', 'ACTIVE', 'ACTIVE'), ('d1', 'meta', 'adset', 's1', 'a1', 'c1', NULL, 'S1', 'ACTIVE', 'ACTIVE'),
    ('d1', 'meta', 'ad', 'x1', 'a1', 'c1', 's1', 'X1', 'ACTIVE', 'ACTIVE'), ('d1', 'meta', 'ad', 'x2', 'a1', 'c1', 's1', 'X2', 'PAUSED', 'PAUSED'),
    ('d1', 'meta', 'campaign', 'c2', 'a1', NULL, NULL, 'C2', 'ACTIVE', 'ACTIVE')`)
  await send('paid', { externalId: 'L1' })
  const id = (await read('L1')).id
  await db.execute({ sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, created_at, parent_id) VALUES ('bump', 'd1', 'hotmart', 'L1B', 'paid', '2026-12-10T12:00:00.000Z', ?)`, args: [id] })
  const ref = async (code) => { const o = await read(code); return [o.traffic_source, o.account_id, o.campaign_id, o.adset_id, o.ad_id] }
  assert.ok(await linkSale('d1', id, { campaignId: 'c2', adsetId: null, adId: 'x1' }))
  assert.ok(await linkSale('outra', id, { campaignId: 'c1', adsetId: null, adId: 'x1' }))
  assert.equal(await linkSale('d1', id, { campaignId: 'c1', adsetId: null, adId: 'x1' }), null)
  await send('paid', { externalId: 'L1' })
  for (const code of ['L1', 'L1B']) assert.deepEqual(await ref(code), ['meta', 'a1', 'c1', 's1', 'x1'])
  assert.equal(await unlinkSale('d1', 'bump'), null)
  assert.deepEqual(await ref('L1'), ['organic', null, null, null, null])
  assert.ok(await unlinkSale('d1', id))
})

test('Turning a campaign off and on updates what is inside it, and a Meta refusal changes nothing', async (t) => {
  const { setAdStatus } = require('../lib/launch/launch-meta.ts')
  await db.execute(`INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, access_token) VALUES ('acc', 'd1', 'meta', 'a1', 'Conta', 'tk')`)
  const sent = []
  let refuse = false
  t.mock.method(globalThis, 'fetch', async (url, init) => { sent.push([String(url).split('/').pop(), init.body.get('status')]); return refuse ? Response.json({ error: { code: 200, message: 'nao' } }, { status: 403 }) : Response.json({ success: true }) })
  const now = async () => Object.fromEntries((await db.execute(`SELECT object_id, effective_status FROM ad_objects WHERE object_id IN ('c1','s1','x1','x2','c2')`)).rows.map((r) => [r.object_id, r.effective_status]))
  assert.deepEqual(await setAdStatus('d1', 'c1', false), { status: 'PAUSED', effective: 'PAUSED' })
  assert.deepEqual(await now(), { c1: 'PAUSED', s1: 'CAMPAIGN_PAUSED', x1: 'CAMPAIGN_PAUSED', x2: 'PAUSED', c2: 'ACTIVE' })
  await setAdStatus('d1', 'c1', true)
  assert.deepEqual(await now(), { c1: 'ACTIVE', s1: 'ACTIVE', x1: 'ACTIVE', x2: 'PAUSED', c2: 'ACTIVE' })
  await setAdStatus('d1', 's1', false)
  assert.equal((await now()).x1, 'ADSET_PAUSED')
  assert.deepEqual(sent, [['c1', 'PAUSED'], ['c1', 'ACTIVE'], ['s1', 'PAUSED']])
  refuse = true
  await assert.rejects(setAdStatus('d1', 'c2', false), /permiss/)
  assert.equal((await now()).c2, 'ACTIVE')
  await assert.rejects(setAdStatus('outra', 'c2', false))
})
