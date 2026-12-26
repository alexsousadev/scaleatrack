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

const { db, initDb } = require('../lib/db/index.ts')
const { buildHourlySchedule, buildScheduleRules, formatHourRanges, isOutsideActiveWindow, localHourNow, suggestScheduleRule } = require('../lib/rules/hourly-schedule.ts')
const { heatmap } = require('../lib/insights.ts')
const { buildRange } = require('../lib/metrics.ts')
const { cleanRule, isDue, matches } = require('../lib/rules/rule-config.ts')
const { evaluateRule, listRules, maybeApplySchedulePauseNow, runRuleNow, saveRule } = require('../lib/rules/rules.ts')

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

test('suggestScheduleRule replica oferta matinal (ligar 05h, pausar 11h) e evita madrugada deficitaria', () => {
  const analysis = buildHourlySchedule([
    { hour: 0, sales: 0, revenue: 0, spend: 600 },
    { hour: 1, sales: 0, revenue: 0, spend: 1000 },
    { hour: 2, sales: 0, revenue: 0, spend: 2200 },
    { hour: 3, sales: 0, revenue: 0, spend: 2622 },
    { hour: 4, sales: 1, revenue: 2642, spend: 1800 },
    { hour: 5, sales: 0, revenue: 0, spend: 1926 },
    { hour: 6, sales: 2, revenue: 5170, spend: 1623 },
    { hour: 7, sales: 1, revenue: 2600, spend: 1100 },
    { hour: 8, sales: 1, revenue: 1500, spend: 1600 },
    { hour: 9, sales: 0, revenue: 0, spend: 1200 },
    { hour: 10, sales: 3, revenue: 6190, spend: 1142 },
    { hour: 11, sales: 0, revenue: 0, spend: 948 },
    { hour: 12, sales: 0, revenue: 0, spend: 1100 },
    { hour: 13, sales: 0, revenue: 0, spend: 1000 },
    { hour: 14, sales: 0, revenue: 0, spend: 1500 },
    { hour: 15, sales: 0, revenue: 0, spend: 1300 },
    { hour: 16, sales: 0, revenue: 0, spend: 700 },
    { hour: 17, sales: 0, revenue: 0, spend: 250 },
    { hour: 18, sales: 0, revenue: 0, spend: 539 },
  ])

  const s = suggestScheduleRule(analysis)
  assert.ok(s)
  assert.equal(s.windowStart, 6)
  assert.equal(s.windowEnd, 10)
  assert.equal(s.activateHour, 5)
  assert.equal(s.pauseHour, 11)
  assert.equal(s.inSales, 7)
  assert.equal(s.totalSales, 8)
  assert.equal(s.windowLabel, '06h–10h')
  assert.equal(s.hasSpendData, true)
  assert.ok(s.savedLoss > 0)
})

test('suggestScheduleRule trata virada de meia-noite, 24h lucrativo e modo sem gasto horario', () => {
  const wrap = buildHourlySchedule([
    { hour: 22, sales: 2, revenue: 6000, spend: 1000 },
    { hour: 23, sales: 2, revenue: 6000, spend: 1200 },
    { hour: 0, sales: 1, revenue: 3000, spend: 800 },
    { hour: 1, sales: 1, revenue: 3000, spend: 900 },
    { hour: 10, sales: 0, revenue: 0, spend: 3000 },
    { hour: 14, sales: 0, revenue: 0, spend: 2500 },
  ])
  const wrapSug = suggestScheduleRule(wrap)
  assert.ok(wrapSug)
  assert.equal(wrapSug.windowStart, 22)
  assert.equal(wrapSug.windowEnd, 1)
  assert.equal(wrapSug.activateHour, 21)
  assert.equal(wrapSug.pauseHour, 2)

  // Tudo lucrativo: nao sugere pausar nada
  const allGood = buildHourlySchedule(
    Array.from({ length: 24 }, (_, hour) => ({ hour, sales: 1, revenue: 3000, spend: 1000 })),
  )
  assert.equal(suggestScheduleRule(allGood), null)

  // Sem gasto por hora: sugere janela concentrada com >= 75% das vendas
  const salesOnly = buildHourlySchedule([
    { hour: 7, sales: 2, revenue: 5000 },
    { hour: 8, sales: 3, revenue: 7500 },
    { hour: 9, sales: 2, revenue: 5000 },
    { hour: 20, sales: 1, revenue: 2500 },
  ])
  const salesOnlySug = suggestScheduleRule(salesOnly)
  assert.ok(salesOnlySug)
  assert.equal(salesOnlySug.hasSpendData, false)
  assert.equal(salesOnlySug.windowStart, 7)
  assert.equal(salesOnlySug.windowEnd, 9)
  assert.equal(salesOnlySug.activateHour, 6)
  assert.equal(salesOnlySug.pauseHour, 10)
})

test('buildScheduleRules gera regras validas em cleanRule, isDue, matches e saveRule', async () => {
  const longOffer = 'Pacote Completo Manual Defeitos Queijos Com Nome Muito Grande Para Testar O Limite De Caracteres'
  const { pauseRule, activateRule } = buildScheduleRules({
    offerName: longOffer,
    level: 'campaign',
    activateHour: 5,
    pauseHour: 11,
  })

  assert.match(activateRule.name, /^Ligar às 05h · /)
  assert.match(pauseRule.name, /^Pausar às 11h · /)
  assert.ok(activateRule.name.length <= 80)
  assert.ok(pauseRule.name.length <= 80)

  const cleanPause = cleanRule(pauseRule.config)
  const cleanActivate = cleanRule(activateRule.config)
  assert.equal(typeof cleanPause, 'object')
  assert.equal(typeof cleanActivate, 'object')
  assert.equal(matches(cleanPause.conditions, { spend: 0, sales: 0, cpa: null, roas: null }), true)
  assert.equal(matches(cleanActivate.conditions, { spend: 0, sales: 0, cpa: null, roas: null }), true)

  // isDue respeita o horario diario no fuso -03:00
  const started = '2026-12-20T03:00:00.000Z' // 00h BRT
  const at11 = Date.parse('2026-12-20T14:05:00.000Z') // 11:05 BRT
  const at05 = Date.parse('2026-12-20T08:05:00.000Z') // 05:05 BRT
  assert.equal(isDue(cleanActivate, null, started, -3, at05), true)
  assert.equal(isDue(cleanPause, null, started, -3, at05), false)
  assert.equal(isDue(cleanPause, null, started, -3, at11), true)

  await initDb()
  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES ('d_sched_rules', 'Dash Rules', 'BRL', -3)` },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES ('off_sched', 'd_sched_rules', 'Manual Queijos', 'active')` },
  ], 'write')

  const r1 = await saveRule('d_sched_rules', { offerId: 'off_sched', ...pauseRule })
  const r2 = await saveRule('d_sched_rules', { offerId: 'off_sched', ...activateRule })
  assert.ok('id' in r1)
  assert.ok('id' in r2)

  const list = await listRules('d_sched_rules')
  assert.equal(list.length, 2)
  assert.ok(list.every((r) => r.live === false && r.enabled === true && r.config.when === 'daily'))
})

test('isOutsideActiveWindow e localHourNow respeitam janela diurna e virada de meia-noite', () => {
  // 03:17 UTC = 00:17 BRT (-3)
  assert.equal(localHourNow(-3, Date.parse('2026-12-22T03:17:00.000Z')), 0)
  // Janela diurna 05h -> 11h
  for (const h of [0, 4, 11, 23]) assert.equal(isOutsideActiveWindow(h, 5, 11), true)
  for (const h of [5, 6, 10]) assert.equal(isOutsideActiveWindow(h, 5, 11), false)
  // Janela noturna 21h -> 02h
  for (const h of [2, 14, 20]) assert.equal(isOutsideActiveWindow(h, 21, 2), true)
  for (const h of [21, 23, 0, 1]) assert.equal(isOutsideActiveWindow(h, 21, 2), false)
  // Iguais = sem janela restritiva
  assert.equal(isOutsideActiveWindow(10, 5, 5), false)
})

test('runRuleNow executa manualmente com prefixo [Manual] sem consumir limite diario automatico', async () => {
  await initDb()
  const dash = 'd_run_now'
  const campId = '120299000000000001'
  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES (?, 'Dash Run Now', 'BRL', -3)`, args: [dash] },
    { sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, enabled, currency, insights_synced_at) VALUES ('acc_rn', ?, 'meta', 'act_rn', 'Conta RN', 1, 'BRL', datetime('now'))`, args: [dash] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES ('off_rn', ?, 'Oferta RN', 'active')`, args: [dash] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, name, status, effective_status) VALUES (?, 'meta', 'campaign', ?, 'act_rn', 'CAMP RN', 'ACTIVE', 'ACTIVE')`, args: [dash, campId] },
    { sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) VALUES (?, ?, 'campaign', 'off_rn')`, args: [dash, campId] },
  ], 'write')

  const saved = await saveRule(dash, {
    offerId: 'off_rn',
    name: 'Pausar às 11h · Oferta RN',
    config: {
      campaigns: [],
      level: 'campaign',
      nameFilter: '',
      action: 'pause',
      percent: 0,
      limitCents: 0,
      conditions: [{ metric: 'spend', op: 'gte', value: 0 }],
      period: 'today',
      when: 'daily',
      everyMin: 60,
      hour: 11,
      maxPerDay: 1,
      guard: false,
    },
  })
  assert.ok('id' in saved)

  const ran = await runRuleNow(dash, saved.id)
  assert.equal(ran.ok, true)
  assert.equal(ran.acted, 1)
  assert.equal(ran.live, false)

  const runs = (await db.execute({ sql: `SELECT detail FROM rule_runs WHERE rule_id = ?`, args: [saved.id] })).rows
  assert.equal(runs.length, 1)
  assert.match(String(runs[0].detail), /^\[Manual\] /)

  const ruleAfter = (await listRules(dash)).find((r) => r.id === saved.id)
  assert.ok(ruleAfter.lastRunAt)
  assert.ok(ruleAfter.lastResult)

  // Execucao manual nao consome o maxPerDay: 1 automatico
  const nextEval = await evaluateRule(dash, 'off_rn', ruleAfter.config, saved.id, false)
  assert.equal(nextEval.find((v) => v.id === campId)?.outcome, 'act')
})

test('maybeApplySchedulePauseNow ignora dentro da janela e pausa manual libera religar as 05h', async () => {
  await initDb()
  const dash = 'd_sched_chain'
  const campId = '120299000000000002'
  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES (?, 'Dash Chain', 'BRL', -3)`, args: [dash] },
    { sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, enabled, currency, insights_synced_at) VALUES ('acc_ch', ?, 'meta', 'act_ch', 'Conta CH', 1, 'BRL', datetime('now'))`, args: [dash] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES ('off_ch', ?, 'Oferta CH', 'active')`, args: [dash] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, name, status, effective_status) VALUES (?, 'meta', 'campaign', ?, 'act_ch', 'CAMP CH', 'PAUSED', 'PAUSED')`, args: [dash, campId] },
    { sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) VALUES (?, ?, 'campaign', 'off_ch')`, args: [dash, campId] },
  ], 'write')

  const { pauseRule, activateRule } = buildScheduleRules({ offerName: 'Oferta CH', level: 'campaign', activateHour: 5, pauseHour: 11 })
  const p = await saveRule(dash, { offerId: 'off_ch', ...pauseRule })
  const a = await saveRule(dash, { offerId: 'off_ch', ...activateRule })
  assert.ok('id' in p && 'id' in a)
  await db.execute({ sql: `UPDATE rules SET live = 1 WHERE id IN (?, ?)`, args: [p.id, a.id] })

  // 08:00 BRT = 11:00 UTC (dentro da janela 05h..11h): nao pausa
  const insideRes = await maybeApplySchedulePauseNow(dash, p.id, Date.parse('2026-12-22T11:00:00.000Z'))
  assert.equal(insideRes, null)

  // Pausa feita pela regra com prefixo [Manual]: "Ligar as 05h" deve enxergar e religar
  await db.execute({
    sql: `INSERT INTO rule_runs (rule_id, rule_name, dashboard_id, offer_id, object_id, object_name, action, result, detail, released, created_at)
          VALUES (?, ?, ?, 'off_ch', ?, 'CAMP CH', 'pause', 'done', '[Manual] Gasto R$ 0,00, 0 vendas.', 0, ?)`,
    args: [p.id, pauseRule.name, dash, campId, new Date().toISOString()],
  })
  const reactivate = await evaluateRule(dash, 'off_ch', activateRule.config, a.id, true)
  assert.equal(reactivate.find((v) => v.id === campId)?.outcome, 'act')
})
