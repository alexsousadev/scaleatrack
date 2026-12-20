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
const spec = (a, x = c) => L.creativeBody(x, a, { b: 'u' }).degrees_of_freedom_spec.creative_features_spec
assert.ok(Object.values(spec(ads[0])).every((v) => v.enroll_status === 'OPT_OUT')); assert.ok(!spec(ads[0]).video_uncrop); assert.ok(!spec(ads[1]).image_uncrop)
assert.equal(spec(ads[0], { ...c, extras: ['enhance_cta'] }).enhance_cta.enroll_status, 'OPT_IN')
assert.equal(L.creativeBody(c, ads[1], { b: 'u' }).object_story_spec.video_data.message, 'proprio')
// Idade: sugestao com Advantage+, limite sem
assert.equal(L.targetingOf({ ...c, ageMin: 30 }).age_min, 18); assert.equal(L.targetingOf({ ...c, ageMin: 30, advantage: false }).age_min, 30)
assert.equal(L.startTimeOf('2026-12-17T00:05', -3), '2026-12-17T00:05:00-03:00')
assert.equal(L.normalizeLaunch({ ads: 'x', budgetCents: '5' }).budgetCents, 2000)
// 1-1-X mantem 1 campanha e 1 conjunto mesmo em ABO; 1-X-1 (adsets) separa um conjunto por criativo.
assert.deepEqual(L.launchPlan({ ...c, budgetLevel: 'adset' }).map((p) => p.adsets.map((x) => x.ads.length)), [[2]])
assert.equal(L.dailyTotal({ ...c, structure: 'single', budgetLevel: 'adset' }), 2000)
assert.deepEqual(L.launchPlan({ ...c, structure: 'adsets', budgetLevel: 'adset' }).map((p) => p.adsets.length), [2])
assert.equal(L.dailyTotal({ ...c, structure: 'adsets', budgetLevel: 'adset' }), 4000)
// Nomes de duplicacao em lote
assert.equal(L.stripCopySuffix('Oferta A (cópia)'), 'Oferta A')
assert.equal(L.stripCopySuffix('Oferta A (cópia 2)'), 'Oferta A')
assert.equal(L.stripCopySuffix('Oferta A #3'), 'Oferta A')
assert.deepEqual(L.previewDuplicateNames('Oferta A', 1, []), ['Oferta A (cópia)'])
assert.deepEqual(L.previewDuplicateNames('Oferta A', 1, ['Oferta A (cópia)']), ['Oferta A #2'])
assert.deepEqual(L.previewDuplicateNames('Oferta A (cópia)', 3, ['Oferta A #2']), ['Oferta A #3', 'Oferta A #4', 'Oferta A #5'])
assert.equal(L.previewDuplicateNames('Oferta A', 25, []).length, 10)
// Carrossel: cartoes viram child_attachments, video com capa
const car = { id: 'k', name: 'CT3', kind: 'carousel', cards: [{ id: 'k1', kind: 'image', hash: 'h1' }, { id: 'k2', kind: 'video', videoId: '7', headline: 'dois' }] }
const ld = L.creativeBody(c, car, { k2: 'capa' }).object_story_spec.link_data
assert.equal(ld.child_attachments.length, 2); assert.equal(ld.child_attachments[1].picture, 'capa'); assert.equal(ld.child_attachments[1].name, 'dois')
assert.deepEqual(L.launchProblems({ ...c, ads: [car] }), [])
assert.equal(L.launchProblems({ ...c, ads: [{ ...car, cards: car.cards.slice(0, 1) }] }).length, 1)
assert.equal(L.normalizeLaunch({ ads: [car] }).ads[0].cards.length, 2)
assert.deepEqual(L.videosOf(car), [{ id: 'k2', videoId: '7' }])
// Horarios: hoje 23:59 e a madrugada seguinte ate 04:59
const opts = L.startChoices(new Date(2026, 11, 18, 15, 0))
assert.equal(opts[0][0], '2026-12-18T23:59'); assert.equal(opts.at(-1)[0], '2026-12-19T04:59')
assert.equal(L.startChoices(new Date(2026, 11, 19, 1, 30))[0][0], '2026-12-19T01:59')
// Dois criativos no mesmo conjunto
const g = { ...c, structure: 'adsets', ads: [...ads, { id: 'x', name: 'CT1-1', kind: 'image', hash: 'h', group: 'a' }] }
assert.deepEqual(L.launchPlan(g)[0].adsets.map((s) => s.ads.map((a) => a.name)), [['X-CT1', 'X-CT1-1'], ['X-CT2']])
assert.equal(L.launchPlan({ ...g, structure: 'campaigns' }).length, 2)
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
