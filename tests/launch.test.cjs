const assert = require('node:assert'); const fs = require('node:fs'); const ts = require('typescript')
const src = ts.transpileModule(fs.readFileSync('lib/launch.ts', 'utf8'), { compilerOptions: { module: 'CommonJS' } }).outputText
const m = { exports: {} }; new Function('module', 'exports', 'require', src)(m, m.exports, require)
const L = m.exports
const ads = [{ id: 'a', name: 'CT1', kind: 'image', hash: 'h' }, { id: 'b', name: 'CT2', kind: 'video', videoId: '9', message: 'proprio' }]
const c = { ...L.emptyLaunch(), name: 'X', accountId: '1', pageId: '2', pixelId: '3', link: 'https://a.com', message: 'geral', ads }
assert.deepEqual(L.launchProblems(c, 579), [])
assert.equal(L.launchProblems({ ...c, budgetCents: 100 }, 579).length, 1)
assert.equal(L.launchProblems({ ...c, ads: [ads[0], { ...ads[1], name: 'CT1' }] }).length, 1)
assert.equal(L.launchProblems({ ...c, link: 'http://a.com' }).length, 1)
// Estruturas e gasto diario
const shape = (s) => L.launchPlan({ ...c, structure: s }).map((p) => p.adsets.map((x) => x.ads.length))
assert.deepEqual(shape('single'), [[2]]); assert.deepEqual(shape('adsets'), [[1, 1]]); assert.deepEqual(shape('campaigns'), [[1], [1]])
assert.equal(L.dailyTotal({ ...c, structure: 'campaigns' }), 4000)
assert.equal(L.dailyTotal({ ...c, structure: 'adsets' }), 2000)
assert.equal(L.dailyTotal({ ...c, structure: 'adsets', budgetLevel: 'adset' }), 4000)
// Orcamento em um nivel so
assert.ok(L.campaignBody(c, 'X').daily_budget); assert.ok(!L.adsetBody(c, 'X', '1').daily_budget)
const abo = { ...c, budgetLevel: 'adset' }
assert.ok(!L.campaignBody(abo, 'X').daily_budget); assert.equal(L.campaignBody(abo, 'X').is_adset_budget_sharing_enabled, false); assert.ok(L.adsetBody(abo, 'X', '1').daily_budget)
assert.equal(L.campaignBody(c, 'X').status, 'PAUSED')
// Extras desligados por padrao, so os do tipo do arquivo
const spec = (a, x = c) => L.creativeBody(x, a, 'u').degrees_of_freedom_spec.creative_features_spec
assert.ok(Object.values(spec(ads[0])).every((v) => v.enroll_status === 'OPT_OUT')); assert.ok(!spec(ads[0]).video_uncrop); assert.ok(!spec(ads[1]).image_uncrop)
assert.equal(spec(ads[0], { ...c, extras: ['enhance_cta'] }).enhance_cta.enroll_status, 'OPT_IN')
assert.equal(L.creativeBody(c, ads[1], 'u').object_story_spec.video_data.message, 'proprio')
// Idade: sugestao com Advantage+, limite sem
assert.equal(L.targetingOf({ ...c, ageMin: 30 }).age_min, 18); assert.equal(L.targetingOf({ ...c, ageMin: 30, advantage: false }).age_min, 30)
assert.equal(L.startTimeOf('2026-12-17T00:05', -3), '2026-12-17T00:05:00-03:00')
assert.equal(L.normalizeLaunch({ ads: 'x', budgetCents: '5' }).budgetCents, 2000)
console.log('launch ok')
// Modelos: validos nas duas moedas e com custo maximo so onde deve
for (const p of L.PRESETS) for (const cur of ['BRL', 'USD']) {
  const x = L.withPreset(c, p, cur)
  const missing = L.launchIssues(x, 100)
  assert.deepEqual(missing.map((i) => i.text), p.id === 'es-cap' && cur === 'USD' ? ['Defina o custo máximo por resultado.'] : [], p.id + cur)
  assert.equal(x.pageId, c.pageId)
}
const cap = L.withPreset(c, L.PRESETS.find((p) => p.id === 'es-cap'), 'BRL')
assert.equal(L.campaignBody(cap, 'X').bid_strategy, 'COST_CAP'); assert.equal(L.adsetBody(cap, 'X', '1').bid_amount, 1800); assert.ok(!('bid_amount' in L.adsetBody(c, 'X', '1')))
const reg = { categories: ['TAIWAN_UNIVERSAL'], identities: {} }
assert.equal(L.withPreset({ ...c, worldwide: true, regional: reg }, L.PRESETS[2], 'BRL').regional, null)
assert.equal(L.withPreset({ ...c, worldwide: true, regional: reg }, L.PRESETS[0], 'BRL').regional, reg)
console.log('modelos ok')
