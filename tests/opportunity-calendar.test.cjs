const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const ts = require('typescript')
require.extensions['.ts'] = (m, filename) => m._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)
const { easter, calendarFor, prepStatus } = require('../lib/offers/opportunity-calendar.ts')

test('datas moveis do calendario de oportunidades', () => {
  assert.equal(easter(2026), '2026-04-05')
  assert.equal(easter(2027), '2027-03-28')
  const y27 = Object.fromEntries(calendarFor(2027).map((i) => [i.id, i.date]))
  assert.equal(y27.carnaval, '2027-02-09')
  assert.equal(y27.maes, '2027-05-09')
  assert.equal(y27.pais, '2027-08-08')
  assert.equal(calendarFor(2026).find((i) => i.id === 'black-friday').date, '2026-11-27')
})

test('status de preparo', () => {
  assert.equal(prepStatus({ date: '2026-12-31', lead: 15 }, '2026-12-22').state, 'preparar')
  assert.equal(prepStatus({ date: '2027-02-09', lead: 25 }, '2026-12-22').state, 'futuro')
  assert.equal(prepStatus({ date: '2026-12-25', lead: 35 }, '2026-12-26').state, 'passou')
})
