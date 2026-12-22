const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scaletrack-schedule-'))
process.env.TURSO_DATABASE_URL = `file:${path.join(dir, 't.db')}`
process.env.TURSO_AUTH_TOKEN = ''
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

const { db, initDb } = require('../lib/db.ts')
const { buildHourlySchedule, formatHourRanges } = require('../lib/hourly-schedule.ts')
const { heatmap } = require('../lib/insights.ts')
const { buildRange } = require('../lib/metrics.ts')

test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

test('buildHourlySchedule destaca turno lucrativo, turnos no prejuizo, picos e faixas contiguas', () => {
  assert.deepEqual(formatHourRanges([6, 7, 8, 9, 14, 15, 22]), ['06h–09h', '14h–15h', '22h'])
  assert.deepEqual(formatHourRanges([]), [])

  const res = buildHourlySchedule([
    { hour: 8, sales: 2, revenue: 6000, spend: 1000, cost: 200 },
    { hour: 9, sales: 4, revenue: 12000, spend: 1500, cost: 400 },
    { hour: 10, sales: 1, revenue: 3000, spend: 500, cost: 100 },
    { hour: 14, sales: 0, revenue: 0, spend: 2500 },
    { hour: 15, sales: 0, revenue: 0, spend: 2000 },
    { hour: 19, sales: 0, revenue: 0, spend: 3000 },
    { hour: 20, sales: 0, revenue: 0, spend: 2500 },
    { hour: 21, sales: 0, revenue: 0, spend: 1500 },
  ])

  const morning = res.dayparts.find((d) => d.id === 'morning')
  const afternoon = res.dayparts.find((d) => d.id === 'afternoon')
  const night = res.dayparts.find((d) => d.id === 'night')
  const dawn = res.dayparts.find((d) => d.id === 'dawn')

  assert.equal(morning.verdict, 'keep')
  assert.equal(afternoon.verdict, 'pause')
  assert.equal(night.verdict, 'pause')
  assert.equal(dawn.verdict, 'idle')
  assert.equal(res.bestDaypart.id, 'morning')
  assert.equal(res.worstDaypart.id, 'night')
  assert.equal(res.worstDaypart.profit, -7000)
  assert.deepEqual(res.peakHours.map((h) => h.hour), [9, 8, 10])
  assert.deepEqual(res.keepRanges, ['08h–10h'])
  assert.deepEqual(res.pauseRanges, ['14h–15h', '19h–21h'])
})

test('buildHourlySchedule sem gasto por hora marca vendas como manter e nao acusa pausar', () => {
  const res = buildHourlySchedule([
    { hour: 7, sales: 1, revenue: 2990 },
    { hour: 11, sales: 2, revenue: 5980 },
  ])
  const morning = res.dayparts.find((d) => d.id === 'morning')
  const afternoon = res.dayparts.find((d) => d.id === 'afternoon')
  const night = res.dayparts.find((d) => d.id === 'night')

  assert.equal(morning.verdict, 'keep')
  assert.equal(afternoon.verdict, 'idle')
  assert.equal(night.verdict, 'idle')
  assert.equal(res.worstDaypart, null)
  assert.deepEqual(res.pauseRanges, [])
  assert.deepEqual(res.keepRanges, ['07h', '11h'])
})

test('heatmap filtra pedidos e gasto por hora pela oferta selecionada (orderIds e campaignIds)', async () => {
  await initDb()
  const dash = 'd_heat_offer'
  const day = '2026-12-20'
  // 12:00 UTC = 09:00 -03:00; 22:00 UTC = 19:00 -03:00
  await db.batch([
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, currency, gross_cents, net_cents, cost_cents, tax_cents, created_at) VALUES
      ('ord_a', ?, 'cakto', 'EA1', 'paid', 'BRL', 3000, 2600, 100, 0, '2026-12-20T12:00:00.000Z'),
      ('ord_b', ?, 'cakto', 'EB1', 'paid', 'BRL', 5000, 4500, 0, 0, '2026-12-20T22:00:00.000Z')`, args: [dash, dash] },
    { sql: `INSERT INTO ad_hourly (dashboard_id, account_id, campaign_id, date, hour, spend_cents) VALUES
      (?, 'acc1', 'camp_a', ?, 9, 500),
      (?, 'acc1', 'camp_a', ?, 19, 1200),
      (?, 'acc1', 'camp_b', ?, 19, 4000)`, args: [dash, day, dash, day, dash, day] },
  ], 'write')

  const range = buildRange(day, day, -3)
  const cells = await heatmap(dash, range, { orderIds: ['ord_a'], campaignIds: ['camp_a'] })
  const h9 = cells.find((c) => c.hour === 9)
  const h19 = cells.find((c) => c.hour === 19)

  assert.equal(cells.length, 2)
  assert.equal(h9.sales, 1)
  assert.equal(h9.revenue, 2600)
  assert.equal(h9.spend, 500)
  assert.equal(h9.profit, 2000)

  assert.equal(h19.sales, 0)
  assert.equal(h19.revenue, 0)
  assert.equal(h19.spend, 1200)
  assert.equal(h19.profit, -1200)
})
