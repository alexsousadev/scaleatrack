const assert = require('node:assert'); const fs = require('node:fs'); const ts = require('typescript')
const src = ts.transpileModule(fs.readFileSync('lib/launch/launch.ts', 'utf8'), { compilerOptions: { module: 'CommonJS', target: ts.ScriptTarget.ES2022 } }).outputText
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
// Resolucao e ordem dos nomes de paginas do Facebook
const mergedPages = L.mergeLaunchPages({
  recent: [
    { name: 'Camp A', config: { pageId: '1', instagramId: 'ig1' } },
    { name: 'Camp B', config: { pageId: '2' } },
    { name: 'Camp C', config: { pageId: '3' } },
    { name: 'Camp D', config: { pageId: '4' } },
  ],
  promotePages: [{ id: '1', name: 'Pagina Promote' }, { id: '5', name: 'Pagina Extra' }],
  accountPages: [{ id: '2', name: 'Pagina Account' }],
  directPages: [{ id: '3', name: 'Pagina Direct' }],
})
assert.deepEqual(mergedPages.map((p) => p.id), ['1', '2', '3', '4', '5'])
assert.deepEqual(mergedPages.map((p) => p.name), [
  'Pagina Promote',
  'Pagina Account',
  'Pagina Direct',
  'Sem nome (4 · usada em Camp D)',
  'Pagina Extra',
])
assert.equal(mergedPages[0].instagramId, 'ig1')
assert.equal(mergedPages[0].used, true)
assert.equal(mergedPages[4].used, false)
// Duplicar/apagar campanha e promover irmao ao remover lead
let seq = 0
const makeId = () => `n${++seq}`
const campMulti = {
  ...c,
  structure: 'campaigns',
  ads: [
    { id: 'g2', name: 'CT2', kind: 'image', hash: 'h2' },
    { id: 'g2b', name: 'CT2-1', kind: 'video', videoId: '99', group: 'g2' },
  ],
}
const dup1 = L.duplicateCampaignInConfig(campMulti, 'c:g2', makeId)
assert.deepEqual(L.launchPlan(dup1.config).map((p) => p.adsets.map((s) => s.ads.map((a) => a.name))), [
  [['X-CT2', 'X-CT2-1']],
  [['X-CT3', 'X-CT3-1']],
])
assert.deepEqual(L.launchProblems(dup1.config), [])
const dupSkip = L.duplicateCampaignInConfig({ ...dup1.config, ads: [{ id: 'g1', name: 'CT1', kind: 'image', hash: 'h1' }, ...dup1.config.ads] }, 'c:g1', makeId)
assert.equal(dupSkip.config.ads.find((a) => a.id === dupSkip.leadId).name, 'CT4')
assert.equal(L.nextCampaignLeadName('PILATES', new Set(['pilates'])), 'PILATES-2')
// Duplicar em single (1-1-X) converte para campaigns com duas campanhas 1-1-2
const dupSingle = L.duplicateCampaignInConfig(c, 'c', makeId)
assert.equal(dupSingle.config.structure, 'campaigns')
assert.deepEqual(L.launchPlan(dupSingle.config).map((p) => p.adsets.map((s) => s.ads.map((a) => a.name))), [
  [['X-CT1', 'X-CT2']],
  [['X-CT3', 'X-CT3-1']],
])
assert.deepEqual(L.launchProblems(dupSingle.config), [])
// Apagar campanha alvo preserva as demais
assert.deepEqual(L.removeCampaignInConfig(dup1.config, 'c:g2').ads.map((a) => a.name), ['CT3', 'CT3-1'])
// Remover lead promove proximo irmao
const grp3 = {
  ...c,
  structure: 'campaigns',
  ads: [
    { id: 'r1', name: 'CT2', kind: 'image', hash: 'h' },
    { id: 'r2', name: 'CT2-1', kind: 'image', hash: 'h', group: 'r1' },
    { id: 'r3', name: 'CT2-2', kind: 'image', hash: 'h', group: 'r1' },
  ],
}
const afterRemove = L.removeAdInConfig(grp3, 'r1')
assert.equal(afterRemove.ads[0].id, 'r2')
assert.equal(afterRemove.ads[0].group, undefined)
assert.equal(afterRemove.ads[1].group, 'r2')
// Extracao de ID e filtro pesquisavel de paginas
assert.equal(L.extractFacebookPageId('1551837424679658'), '1551837424679658')
assert.equal(L.extractFacebookPageId('https://www.facebook.com/1551837424679658'), '1551837424679658')
assert.equal(L.extractFacebookPageId('https://www.facebook.com/profile.php?id=1444973122038231'), '1444973122038231')
assert.equal(L.extractFacebookPageId('https://www.facebook.com/p/Minha-Pagina-1234567890123/'), '1234567890123')
assert.equal(L.extractFacebookPageId('texto comum sem id'), null)
const searchablePages = [
  { id: '1111111', name: 'Ateliê Criativo', instagramId: '', used: true },
  { id: '2222222', name: 'FeEduca', instagramId: '', used: false },
  { id: '3333333', name: 'FeEduca', instagramId: '', used: false },
]
assert.deepEqual(L.filterLaunchPages(searchablePages, 'atelie').map((p) => p.id), ['1111111'])
assert.deepEqual(L.filterLaunchPages(searchablePages, '3333').map((p) => p.id), ['3333333'])
assert.deepEqual(L.filterLaunchPages(searchablePages, 'https://facebook.com/2222222').map((p) => p.id), ['2222222'])
// Paginas pessoais salvas manualmente e merge com assigned/creative
const savedInit = L.cleanSavedLaunchPages([
  { id: '1551837424679658', name: 'Diego Herrera' },
  { id: 'https://www.facebook.com/profile.php?id=1444973122038231', name: 'Eletrocardiograma Visual' },
  { id: 'invalido', name: 'Ignorar' },
  { id: '1551837424679658', name: 'Duplicado' },
])
assert.deepEqual(savedInit, [
  { id: '1551837424679658', name: 'Diego Herrera' },
  { id: '1444973122038231', name: 'Eletrocardiograma Visual' },
])
const upserted = L.upsertSavedLaunchPage(savedInit, { id: 'https://www.facebook.com/1343247592213644', name: 'Antonio Ramírez' })
assert.equal(upserted.pages[0].id, '1343247592213644')
assert.equal(upserted.pages.length, 3)
const updatedExisting = L.upsertSavedLaunchPage(upserted.pages, { id: '1551837424679658', name: 'Diego H.' })
assert.equal(updatedExisting.pages.length, 3)
assert.equal(updatedExisting.pages[0].name, 'Diego H.')
assert.throws(() => L.upsertSavedLaunchPage([], { id: 'abc', name: 'Teste' }))
assert.throws(() => L.upsertSavedLaunchPage([], { id: '123456', name: '  ' }))
assert.deepEqual(L.removeSavedLaunchPage(updatedExisting.pages, '1551837424679658').map((p) => p.id), ['1343247592213644', '1444973122038231'])

const mergedWithSaved = L.mergeLaunchPages({
  recent: [{ name: 'Camp Pessoal', config: { pageId: '1551837424679658' } }],
  savedPages: [{ id: '1551837424679658', name: 'Diego Herrera' }],
  accountPages: [{ id: '900001', name: 'Pessoal A' }],
  assignedPages: [{ id: '900002', name: 'Atribuída B' }],
  businessPages: [{ id: '900003', name: 'BM C' }],
  creativePages: [{ id: '900004', instagramId: 'ig999' }],
})
assert.equal(mergedWithSaved[0].name, 'Diego Herrera')
assert.equal(mergedWithSaved[0].saved, true)
assert.equal(mergedWithSaved.find((p) => p.id === '900001').personal, true)
assert.equal(mergedWithSaved.find((p) => p.id === '900003').personal, false)
assert.equal(mergedWithSaved.find((p) => p.id === '900004').instagramId, 'ig999')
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
// Texto principal e titulo por criativo: isolamento, limpeza explicita e compatibilidade
const copyAds = [
  { id: 'a', name: 'CT1', kind: 'image', hash: 'h1', message: 'texto 1', headline: 'titulo 1' },
  { id: 'b', name: 'CT2', kind: 'video', videoId: '9', message: 'texto 2', headline: 'titulo 2' },
]
const copyCfg = { ...c, message: 'geral', headline: 'geral-t', ads: copyAds }
assert.equal(L.adMessage(copyCfg, copyAds[0]), 'texto 1')
assert.equal(L.adMessage(copyCfg, copyAds[1]), 'texto 2')
assert.equal(L.adHeadline(copyCfg, copyAds[0]), 'titulo 1')
assert.equal(L.adHeadline(copyCfg, copyAds[1]), 'titulo 2')
assert.equal(L.creativeBody(copyCfg, copyAds[0]).object_story_spec.link_data.message, 'texto 1')
assert.equal(L.creativeBody(copyCfg, copyAds[0]).object_story_spec.link_data.name, 'titulo 1')
assert.equal(L.creativeBody(copyCfg, copyAds[1], { b: 'u' }).object_story_spec.video_data.message, 'texto 2')
assert.equal(L.creativeBody(copyCfg, copyAds[1], { b: 'u' }).object_story_spec.video_data.title, 'titulo 2')
// String vazia explicita nao volta para o texto geral
const cleared = { ...copyCfg, ads: [copyAds[0], { ...copyAds[1], message: '', headline: '' }] }
assert.equal(L.adMessage(cleared, cleared.ads[1]), '')
assert.equal(L.adHeadline(cleared, cleared.ads[1]), '')
assert.equal(L.creativeBody(cleared, cleared.ads[1], { b: 'u' }).object_story_spec.video_data.message, '')
assert.equal(L.creativeBody(cleared, cleared.ads[1], { b: 'u' }).object_story_spec.video_data.title, undefined)
assert.deepEqual(L.launchIssues(cleared).map((i) => i.text), ['Escreva o texto principal de CT2.'])
const normalizedCleared = L.normalizeLaunch(cleared)
assert.equal(normalizedCleared.ads[1].message, '')
assert.equal(normalizedCleared.ads[1].headline, '')
assert.deepEqual(L.launchIssues(normalizedCleared).map((i) => i.text), ['Escreva o texto principal de CT2.'])
// Varios sem texto listam os nomes; todos sem texto mostram mensagem geral
const twoMissing = { ...copyCfg, ads: [copyAds[0], { ...copyAds[1], message: '' }, { id: 'c', name: 'CT3', kind: 'image', hash: 'h3', message: '' }] }
assert.deepEqual(L.launchIssues(twoMissing).map((i) => i.text), ['Falta texto principal em: CT2, CT3.'])
assert.deepEqual(L.launchIssues({ ...copyCfg, message: '', ads: [{ ...copyAds[0], message: '' }, { ...copyAds[1], message: '' }] }).map((i) => i.text), ['Escreva o texto principal.'])
// Compatibilidade com rascunho antigo: sem message/headline (undefined) herda o geral
const legacy = { ...copyCfg, ads: [{ id: 'a', name: 'CT1', kind: 'image', hash: 'h1' }] }
assert.equal(L.adMessage(legacy, legacy.ads[0]), 'geral')
assert.equal(L.adHeadline(legacy, legacy.ads[0]), 'geral-t')
// Cartao de carrossel vazio usa o titulo do proprio anuncio
const carOwn = { ...car, headline: 'titulo carrossel', cards: [{ id: 'k1', kind: 'image', hash: 'h1', headline: '' }, { id: 'k2', kind: 'video', videoId: '7', headline: 'dois' }] }
const ldOwn = L.creativeBody(copyCfg, carOwn, { k2: 'capa' }).object_story_spec.link_data
assert.equal(ldOwn.child_attachments[0].name, 'titulo carrossel')
assert.equal(ldOwn.child_attachments[1].name, 'dois')
console.log('modelos ok')
