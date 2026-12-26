const assert = require('node:assert/strict')
const test = require('node:test')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(require('node:fs').readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename)
const { adClickMetrics } = require('../lib/tracking/ad-click-metrics.ts')

test('Campaign metrics use link clicks rather than total ad interactions', () => {
  const m = adClickMetrics({ spend: 1251, clicks: 22, link_clicks: 4, impressions: 364 })
  assert.equal(m.clicks, 4)
  assert.equal(m.totalClicks, 22)
  assert.equal(m.cpc, 313)
  assert.equal((m.ctr * 100).toFixed(2), '1.10')
})

test('No link clicks means no CPC even if the ad had other clicks', () => {
  const m = adClickMetrics({ spend: 15, clicks: 3, link_clicks: 0, impressions: 100 })
  assert.equal(m.clicks, 0)
  assert.equal(m.cpc, null)
  assert.equal(m.ctr, 0)
  assert.equal(adClickMetrics(null).ctr, null)
})

test('Provided tracking table totals reproduce R$158.54, 182 clicks and R$0.87 CPC', () => {
  const cents = [1807,1563,1489,1316,1251,1230,1179,1037,1022,975,915,847,650,556,15,2]
  const clicks = [23,28,15,26,4,12,7,14,13,11,9,8,4,8,0,0]
  const spend = cents.reduce((a,b)=>a+b,0)
  const m = adClickMetrics({ spend, link_clicks: clicks.reduce((a,b)=>a+b,0), clicks: 999 })
  assert.equal(spend, 15854)
  assert.equal(m.clicks, 182)
  assert.equal(m.cpc, 87)
})
