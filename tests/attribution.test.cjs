const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename)
const { normalize } = require('../lib/orders/adapters/index.ts')
const { parseAdRef } = require('../lib/tracking/utm.ts')
const { domainAllowed } = require('../lib/tracking/attribution.ts')

const hotmart = (origin) => normalize('hotmart', { event: 'PURCHASE_APPROVED', data: { product: { id: 1, name: 'P' }, buyer: {}, purchase: { transaction: 'T1', status: 'APPROVED', order_date: 1792080000000, price: { value: 10, currency_value: 'BRL' }, origin } } })
const vid = '0123456789abcdef0123456789abcdef'

test('Hotmart: campanha, conjunto e anuncio compactados no sck', () => {
  const sck = 'FBjLj6ae9e6ebahQwK21wXxRC 1|120249801100050320hQwK21wXxRS 1|120249801100070320hQwK21wXxRA 1|120249801100060320hQwK21wXxRInstagram_Feed'
  const order = hotmart({ sck, src: 'C 1|120249801100050320' })
  const ref = parseAdRef(order.utms, order.clickIds)
  assert.deepEqual([ref.trafficSource, ref.campaignId, ref.adsetId, ref.adId], ['meta', '120249801100050320', '120249801100070320', '120249801100060320'])
  assert.equal(order.utms.utm_source, 'FB')
  assert.equal(order.utms.utm_term, 'Instagram_Feed')
})

test('Hotmart: codigo proprio leva visitante e anuncio', () => {
  const order = hotmart({ sck: `rt1-${vid}-120249801100050320-0-120249801100060320-fb` })
  const ref = parseAdRef(order.utms, order.clickIds)
  assert.equal(order.visitorId, vid)
  assert.deepEqual([ref.trafficSource, ref.campaignId, ref.adsetId, ref.adId], ['meta', '120249801100050320', null, '120249801100060320'])
})

test('token desconhecido nao vira campanha', () => {
  const order = hotmart({ sck: 'vbzsmwqbvzr5' })
  const ref = parseAdRef(order.utms, order.clickIds)
  assert.deepEqual([ref.trafficSource, ref.campaignId, ref.adId, order.visitorId], ['organic', null, null, null])
})

test('Wiapy: sufixos nas UTMs', () => {
  const order = normalize('wiapy', { payment: { id: 'W1', status: 'paid', amount: 1000, fee: 0, dt_create: '2026-12-01 10:00:00' }, checkout: { title: 'P' }, tracking: { utm_source: 'FB', utm_content: 'A|120249822187700634::PAZXh0abc_aem_x::', utm_term: `Feed::rt-${vid}`, fbp: 'fb.1.1.2', useragent: 'UA' } })
  assert.equal(parseAdRef(order.utms, order.clickIds).adId, '120249822187700634')
  assert.equal(order.clickIds.fbclid, 'PAZXh0abc_aem_x')
  assert.deepEqual([order.visitorId, order.utms.utm_term, order.fbp, order.userAgent], [vid, 'Feed', 'fb.1.1.2', 'UA'])
})

test('nome de campanha com % solto nao derruba o webhook', () => {
  assert.equal(parseAdRef({ utm_campaign: '50% OFF|120249801100050320' }).campaignId, '120249801100050320')
})

test('dominio permitido', () => {
  assert.equal(domainAllowed('site.com/a', 'https://www.site.com/a/b'), true)
  assert.equal(domainAllowed('site.com', 'https://outrosite.com/'), false)
  assert.equal(domainAllowed('', 'https://x.com'), true)
})
