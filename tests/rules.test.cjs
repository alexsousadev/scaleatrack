const assert = require('node:assert/strict'); const fs = require('node:fs'); const test = require('node:test'); const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f)
const { cleanRule, matches, nextAmount, isDue, periodDays, ruleSentence, resumeDue, isCut, periodsOf, cleanCap, capRoom } = require('../lib/rules/rule-config.ts')
const base = { level: 'campaign', action: 'pause', period: 'today', conditions: [{ metric: 'spend', op: 'gte', value: 1500 }, { metric: 'sales', op: 'eq', value: 0 }], when: 'interval', everyMin: 60, maxPerDay: 1 }

test('Invalid rules are refused and safe defaults are filled', () => {
  const ok = cleanRule(base)
  assert.equal(ok.guard, true)
  assert.match(ruleSentence(ok, 'BRL', []), /pausar campanhas que estão no ar em todas as ofertas se gasto ≥ R\$\s15,00 e vendas = 0/)
  assert.match(cleanRule({ ...base, conditions: [{ metric: 'sales', op: 'eq', value: '' }] }), /Preencha/)
  assert.match(cleanRule({ ...base, conditions: [] }), /condição/)
  assert.match(cleanRule({ ...base, action: 'bid_up', percent: 10, limitCents: 100 }), /conjunto/)
  assert.match(cleanRule({ ...base, action: 'budget_up', percent: 20 }), /até quanto/)
  assert.match(cleanRule({ ...base, action: 'budget_up', percent: 500, limitCents: 9 }), /1%/)
  assert.match(cleanRule({ ...base, action: 'toString' }), /incompleta/)
})

test('All conditions must hold and missing numbers never match', () => {
  assert.equal(matches(base.conditions, { sales: 0, spend: 1500, cpa: null, roas: 0 }), true)
  assert.equal(matches(base.conditions, { sales: 1, spend: 9000, cpa: 9000, roas: 1 }), false)
  assert.equal(matches([{ metric: 'cpa', op: 'lt', value: 5000 }], { sales: 0, spend: 100, cpa: null, roas: null }), false)
  assert.equal(matches([], { sales: 0, spend: 0, cpa: null, roas: null }), false)
})

test('Groups joined by OR need only one of them to hold', () => {
  const c = cleanRule({ ...base, conditions: [{ ...base.conditions[0], or: true }, base.conditions[1], { metric: 'roas', op: 'lt', value: 1.5, or: true }] })
  assert.equal(c.conditions[0].or, undefined)
  const on = (sales, spend, roas) => matches(c.conditions, { sales, spend, cpa: null, roas })
  assert.equal(on(0, 1500, 0), true)
  assert.equal(on(3, 9000, 1.2), true)
  assert.equal(on(3, 9000, 2), false)
  assert.equal(on(0, 100, null), false)
  assert.match(ruleSentence(c, 'BRL', ['A', 'B', 'C']), /em A, B e C se \(gasto ≥ R\$\s15,00 e vendas = 0\) ou ROAS < 1,5/)
})

test('A rule can be limited to some campaigns and never widens by mistake', () => {
  const c = cleanRule({ ...base, campaigns: [{ id: '120', name: 'CT3' }, { id: '121', name: 'CT4' }] })
  assert.deepEqual(c.campaigns.map((x) => x.id), ['120', '121'])
  assert.match(ruleSentence(c, 'BRL', ['A']), /\(só CT3 e CT4\) se/)
  assert.match(cleanRule({ ...base, campaigns: [{ id: '' }] }), /Campanha inválida/)
  assert.deepEqual(cleanRule(base).campaigns, [])
})

test('Budgets move by the percentage and stop at the limit', () => {
  assert.equal(nextAmount(1000, 20, true, 5000), 1200)
  assert.equal(nextAmount(1000, 20, true, 1100), 1100)
  assert.equal(nextAmount(1100, 20, true, 1100), null)
  assert.equal(nextAmount(2000, 20, true, 1100), null)
  assert.equal(nextAmount(1000, 50, false, 800), 800)
  assert.equal(nextAmount(700, 50, false, 800), null)
})

test('Schedules respect the local time of the dashboard', () => {
  const now = Date.parse('2026-12-16T12:30:00Z') // 09:30 em Brasilia
  const daily = { when: 'daily', everyMin: 60, hour: 9 }
  assert.equal(isDue(daily, null, '2026-12-16T11:00:00Z', -3, now), true)
  assert.equal(isDue(daily, null, '2026-12-16T12:10:00Z', -3, now), false)
  assert.equal(isDue(daily, '2026-12-16T12:01:00Z', '2026-12-01T00:00:00Z', -3, now), false)
  assert.equal(isDue({ ...daily, when: 'interval' }, '2026-12-16T11:45:00Z', '', -3, now), false)
  assert.equal(isDue({ ...daily, when: 'interval' }, '2026-12-16T11:30:20Z', '', -3, now), true)
  assert.deepEqual(periodDays('today', -3, Date.parse('2026-12-17T01:00:00Z')), ['2026-12-16', '2026-12-16'])
  assert.deepEqual(periodDays('last7', -3, now), ['2026-12-10', '2026-12-16'])
})

test('Checkout, CPC and CTR metrics: zero checkouts is a number, missing ratios never match', () => {
  const none = { sales: 0, spend: 2500, cpa: null, roas: null, ic: 0, cost_per_ic: null, cpc: 150, ctr: 0.8 }
  const cut = cleanRule({ ...base, conditions: [{ metric: 'spend', op: 'gte', value: 2500 }, { metric: 'ic', op: 'eq', value: 0 }] })
  assert.equal(matches(cut.conditions, none), true)
  assert.equal(matches(cut.conditions, { ...none, ic: 2 }), false)
  assert.equal(matches([{ metric: 'cost_per_ic', op: 'gt', value: 1000 }], none), false)
  assert.equal(matches([{ metric: 'cost_per_ic', op: 'gt', value: 1000 }], { ...none, ic: 2, cost_per_ic: 1250 }), true)
  assert.equal(matches([{ metric: 'ctr', op: 'lt', value: 1 }], none), true)
  assert.equal(matches([{ metric: 'ctr', op: 'lt', value: 1 }], { ...none, ctr: null }), false)
  assert.equal(matches([{ metric: 'cpc', op: 'gt', value: 100 }], { ...none, cpc: null }), false)
  assert.equal(matches([{ metric: 'ic', op: 'eq', value: 0 }], { sales: 0, spend: 0, cpa: null, roas: null }), false)
  const c = cleanRule({ ...base, conditions: [{ metric: 'cpc', op: 'gt', value: '1.5' }, { metric: 'ctr', op: 'lt', value: '1.2' }] })
  assert.equal(c.conditions[0].value, 2)
  assert.equal(c.conditions[1].value, 1.2)
  assert.match(ruleSentence(cut, 'BRL', []), /gasto ≥ R\$\s25,00 e checkouts iniciados = 0/)
})

test('Per-condition period lets 7 days and today live in one rule', () => {
  const c = cleanRule({ ...base, period: 'last7', conditions: [{ metric: 'roas', op: 'gte', value: '1,5'.replace(',', '.') }, { metric: 'roas', op: 'lt', value: 0.8, period: 'today' }, { metric: 'spend', op: 'gt', value: 1, period: 'last7' }] })
  assert.equal(c.conditions[0].period, undefined)
  assert.equal(c.conditions[1].period, 'today')
  assert.equal(c.conditions[2].period, undefined)
  assert.deepEqual(periodsOf(c), ['last7', 'today'])
  const week = { sales: 5, spend: 9000, cpa: 1800, roas: 1.8 }
  assert.equal(matches(c.conditions, week, { today: { sales: 0, spend: 900, cpa: null, roas: 0.5 } }), true)
  assert.equal(matches(c.conditions, week, { today: { sales: 1, spend: 900, cpa: 900, roas: 1.2 } }), false)
  assert.match(ruleSentence(c, 'BRL', []), /ROAS < 0,8 \(hoje\)/)
  assert.match(cleanRule({ ...base, conditions: [{ metric: 'roas', op: 'lt', value: 1, period: 'x' }] }), /inválida/)
})

test('Pause only today is a cut and resumes after local midnight', () => {
  const c = cleanRule({ ...base, action: 'pause_today' })
  assert.equal(c.action, 'pause_today')
  assert.equal(isCut('pause_today'), true)
  assert.match(ruleSentence(c, 'BRL', []), /pausar só hoje/)
  const at = '2026-12-16T20:00:00Z' // 17h em Brasilia
  assert.equal(resumeDue(at, -3, Date.parse('2026-12-17T02:30:00Z')), false) // 23h30 ainda e dia 16
  assert.equal(resumeDue(at, -3, Date.parse('2026-12-17T03:01:00Z')), true) // 00:01 do dia 17
})

test('Daily budget cap limits growth by operation and by account', () => {
  const cap = cleanCap({ total: 100000, accounts: { a1: 30000, bad: -5, 'x y': 9 } })
  assert.deepEqual(cap.accounts, { a1: 30000 })
  assert.equal(capRoom(cleanCap({}), 'a1', 999999, 999999, 1), null)
  assert.equal(capRoom(cap, 'a2', 90000, 0, 1), 10000)
  assert.equal(capRoom(cap, 'a1', 50000, 28000, 1), 2000)
  assert.equal(capRoom(cap, 'a2', 120000, 0, 1), 0)
  assert.equal(capRoom(cap, 'a2', 90000, 0, 5), 2000)
})
