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
const { db, initDb } = require('../lib/db.ts')
const { ingestOrder } = require('../lib/orders.ts')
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
