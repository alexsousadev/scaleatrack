const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)
process.env.TURSO_DATABASE_URL ||= 'file::memory:'
const { normalizePhone, buildPayload } = require('../lib/meta/capi.ts')
const { normalizeKirvano } = require('../lib/orders/adapters/kirvano.ts')
const { normalizeCakto } = require('../lib/orders/adapters/cakto.ts')
const { domainAllowed } = require('../lib/tracking/attribution.ts')

test('telefone BR ganha DDI 55 e perde zero a esquerda', () => {
  assert.equal(normalizePhone('(011) 98765-4321', 'BR'), '5511987654321')
  assert.equal(normalizePhone('11 98765-4321', null, 'BRL'), '5511987654321')
  assert.equal(normalizePhone('+55 11 98765-4321', 'BR'), '5511987654321')
  assert.equal(normalizePhone('+1 415 555 0100', 'US'), '14155550100')
})

test('nome sem acento, sobrenome e horario no futuro', () => {
  const p = buildPayload({ eventName: 'Purchase', eventId: 'x', eventTime: Date.now() / 1000 + 3600, firstName: 'João', lastName: 'da Silva' }, 'no_ip')
  const p2 = buildPayload({ eventName: 'Purchase', eventId: 'x', eventTime: 1, firstName: 'joao' }, 'no_ip')
  assert.deepEqual(p.user_data.fn, p2.user_data.fn)
  assert.ok(p.user_data.ln)
  assert.ok(p.event_time <= Math.floor(Date.now() / 1000))
})

test('carrinho abandonado nao vira pedido', () => {
  assert.equal(normalizeKirvano({ event: 'ABANDONED_CART', sale_id: 'k1', total_price: 'R$ 10,00' }), null)
  assert.equal(normalizeCakto({ event: 'ABANDONED_CART', data: { id: 'c1', amount: 10 } }), null)
})

test('caminho autorizado nao libera prefixo parecido', () => {
  assert.equal(domainAllowed('site.com/curso', 'https://site.com/curso'), true)
  assert.equal(domainAllowed('site.com/curso', 'https://site.com/curso/aula'), true)
  assert.equal(domainAllowed('site.com/curso', 'https://site.com/curso-2'), false)
})
