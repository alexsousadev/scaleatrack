const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const ts = require('typescript')

require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

const {
  presetRanges,
  shiftMonth,
  monthGrid,
  applyCalendarClick,
  previewRange,
  formatRangeLabel,
} = require('../lib/date-range.ts')

test('presetRanges inclui 3 dias e calcula intervalos exatos em UTC', () => {
  const ranges = presetRanges('2026-12-21')
  const byLabel = Object.fromEntries(ranges.map((r) => [r.label, [r.from, r.to]]))
  assert.deepEqual(byLabel.Hoje, ['2026-12-21', '2026-12-21'])
  assert.deepEqual(byLabel.Ontem, ['2026-12-20', '2026-12-20'])
  assert.deepEqual(byLabel['3 dias'], ['2026-12-19', '2026-12-21'])
  assert.deepEqual(byLabel['7 dias'], ['2026-12-15', '2026-12-21'])
  assert.deepEqual(byLabel['15 dias'], ['2026-12-07', '2026-12-21'])
  assert.deepEqual(byLabel['30 dias'], ['2026-11-22', '2026-12-21'])
})

test('applyCalendarClick faz selecao em dois cliques e inverte se segunda data for anterior', () => {
  const step1 = applyCalendarClick(null, '2026-12-12')
  assert.deepEqual(step1, { draftStart: '2026-12-12', committed: null })

  const forward = applyCalendarClick(step1.draftStart, '2026-12-18')
  assert.deepEqual(forward, { draftStart: null, committed: ['2026-12-12', '2026-12-18'] })

  const backward = applyCalendarClick(step1.draftStart, '2026-12-05')
  assert.deepEqual(backward, { draftStart: null, committed: ['2026-12-05', '2026-12-12'] })

  const single = applyCalendarClick(step1.draftStart, '2026-12-12')
  assert.deepEqual(single, { draftStart: null, committed: ['2026-12-12', '2026-12-12'] })
})

test('previewRange destaca intervalo ativo ou rascunho com hover', () => {
  assert.deepEqual(previewRange('2026-12-01', '2026-12-07', null, '2026-12-20'), ['2026-12-01', '2026-12-07'])
  assert.deepEqual(previewRange('2026-12-01', '2026-12-07', '2026-12-10', null), ['2026-12-10', '2026-12-10'])
  assert.deepEqual(previewRange('2026-12-01', '2026-12-07', '2026-12-10', '2026-12-15'), ['2026-12-10', '2026-12-15'])
  assert.deepEqual(previewRange('2026-12-01', '2026-12-07', '2026-12-10', '2026-12-04'), ['2026-12-04', '2026-12-10'])
})

test('monthGrid e shiftMonth montam semanas completas e viram o ano', () => {
  const grid = monthGrid(2026, 12)
  assert.equal(grid.length % 7, 0)
  // 2026-12-01 eh terca-feira -> 2 dias de novembro antes
  assert.equal(grid[0].iso, '2026-11-29')
  assert.equal(grid[0].inMonth, false)
  assert.equal(grid[2].iso, '2026-12-01')
  assert.equal(grid[2].inMonth, true)
  assert.ok(grid.some((c) => c.iso === '2026-12-31' && c.inMonth))
  assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 })
  assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 })
})

test('formatRangeLabel formata mesmo dia, mesmo mes, meses diferentes e anos diferentes', () => {
  assert.equal(formatRangeLabel('2026-12-21', '2026-12-21', '2026-12-21'), '21 dez')
  assert.equal(formatRangeLabel('2026-12-12', '2026-12-18', '2026-12-21'), '12 – 18 dez')
  assert.equal(formatRangeLabel('2026-11-28', '2026-12-05', '2026-12-21'), '28 nov – 05 dez')
  assert.equal(formatRangeLabel('2025-12-29', '2026-01-03', '2026-12-21'), '29 dez 25 – 03 jan')
})
