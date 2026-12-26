const assert = require('node:assert/strict'); const fs = require('node:fs'); const test = require('node:test'); const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f)
const { cleanPartners, splitProfit, isMonth } = require('../lib/dre.ts')
const { cleanRef } = require('../lib/offers/offer-refs.ts')
const { validatePack } = require('../lib/config-pack-schema.ts')
const { hashToken, validTokenShape } = require('../lib/auth/share-links.ts')

test('Partners must add up to 100% and the split keeps every cent', () => {
  assert.match(cleanPartners({ partners: [{ name: 'A', percent: 60 }, { name: 'B', percent: 30 }] }), /100%/)
  assert.match(cleanPartners({ partners: [{ name: '', percent: 100 }] }), /nome/)
  const s = cleanPartners({ partners: [{ name: 'A', percent: 33.34 }, { name: 'B', percent: 33.33 }, { name: 'C', percent: 33.33 }], proLaboreCents: 1000 })
  const r = splitProfit(10001, s)
  assert.equal(r.distributable, 9001)
  assert.equal(r.shares.reduce((t, x) => t + x.cents, 0), 9001)
  assert.equal(splitProfit(500, { partners: [], proLaboreCents: 0 }).shares.length, 0)
  assert.equal(isMonth('2026-13'), false)
  assert.equal(isMonth('2026-02'), true)
})

test('Reference links accept only http(s)', () => {
  assert.match(cleanRef({ kind: 'page', url: 'javascript:alert(1)' }), /http/)
  assert.match(cleanRef({ kind: 'nope', body: 'x' }), /Tipo/)
  assert.match(cleanRef({ kind: 'hook' }), /link ou um texto/)
  const ok = cleanRef({ kind: 'hook', url: ' https://example.com/a ', body: 'x', tags: 'Foo, foo, bar' })
  assert.deepEqual(ok.tags, ['foo', 'bar'])
  assert.equal(ok.url, 'https://example.com/a')
})

test('Config pack is validated strictly', () => {
  const crit = { matureDays: 2, pauseBelow: 1.3, scaleAbove: 2, cpvShare: 0.05, checkoutShare: 0.25 }
  const base = { format: 'scaletrack-config', version: 1, criteria: { base: crit, offers: {} }, goal: { dailyCents: 0, monthlyCents: 100 } }
  assert.ok(validatePack(base).pack)
  assert.match(validatePack({ ...base, token: 'x' }).error, /desconhecido/)
  assert.match(validatePack({ ...base, version: 2 }).error, /versão/)
  assert.match(validatePack({ ...base, goal: { dailyCents: -1, monthlyCents: 0 } }).error, /goal/)
  assert.match(validatePack({ ...base, criteria: { base: { ...crit, secret: 1 }, offers: {} } }).error, /desconhecido/)
  assert.match(validatePack({ ...base, rules: [{ name: 'r', offerNames: [], config: { action: 'x' } }] }).error, /rules\[0\]/)
})

test('Share tokens are only stored hashed', () => {
  assert.equal(hashToken('abc').length, 64)
  assert.notEqual(hashToken('abc'), 'abc')
  assert.equal(validTokenShape('short'), false)
  assert.equal(validTokenShape('A'.repeat(32)), true)
})
