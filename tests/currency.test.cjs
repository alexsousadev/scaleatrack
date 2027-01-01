const assert = require('node:assert/strict'); const fs = require('node:fs'); const test = require('node:test'); const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f)
const { normalize } = require('../lib/orders/adapters/index.ts')
const hotmart = (commissions, price) => normalize('hotmart', { event: 'PURCHASE_APPROVED', data: { product: { id: 1, name: 'P' }, buyer: {}, commissions, purchase: { transaction: 'T', status: 'APPROVED', order_date: 1792080000000, price } } })

test('Hotmart: comissao em dolar vira real pela conversao do webhook', () => {
  const o = hotmart([{ source: 'MARKETPLACE', currency_value: 'USD', value: 0.49 }, { source: 'PRODUCER', currency_value: 'USD', value: 3.43, currency_conversion: { converted_value: 19.8, converted_to_currency: 'BRL', conversion_rate: 5.772976 } }], { value: 172, currency_value: 'UYU' })
  assert.deepEqual([o.currency, o.netCents, o.grossCents, o.original], ['BRL', 1980, 2263, { currency: 'USD', netCents: 343 }])
})
test('Hotmart: sem conversao devolve em dolar em vez de perder a venda', () => {
  const o = hotmart([{ source: 'MARKETPLACE', currency_value: 'USD', value: 0.49 }, { source: 'PRODUCER', currency_value: 'USD', value: 3.43 }], { value: 172, currency_value: 'UYU' })
  assert.deepEqual([o.currency, o.netCents, o.grossCents], ['USD', 343, 392])
})
test('Outras plataformas: usa a moeda informada e nao adivinha quando falta', () => {
  const lowify = (extra) => normalize('lowify', { event: 'sale.paid', order_id: 1, sale_amount: 9.9, product: { name: 'P' }, ...extra })
  assert.equal(lowify({}).currency, undefined)
  assert.equal(lowify({ currency: 'usd' }).currency, 'USD')
  assert.equal(normalize('kirvano', { event: 'SALE_APPROVED', sale_id: 'a', total_price: 'US$ 9,90' }).currency, 'USD')
  assert.equal(normalize('kirvano', { event: 'SALE_APPROVED', sale_id: 'a', total_price: 'R$ 9,90' }).currency, 'BRL')
})
test('Oferta liga ao produto pelo nome, com ou sem bonus', () => {
  const { nameKey, offerOfProduct } = require('../lib/offers/offer-config.ts')
  assert.equal(nameKey('Economía en Claro + BONOS'), nameKey('economia en  claro'))
  assert.notEqual(nameKey('+300 Actividades'), nameKey('+100 Actividades'))
  const offers = [{ id: 'a', name: 'Kit Física', products: [] }, { id: 'b', name: 'Outra', products: ['Kit Física + BONOS'] }]
  assert.equal(offerOfProduct(offers, 'Kit Física + BONOS').id, 'b')
  assert.equal(offerOfProduct(offers, 'kit fisica').id, 'a')
  assert.equal(offerOfProduct(offers, null), undefined)
})
test('Hotmart: so o pedido com codigo do principal e order bump', () => {
  const bump = (order_bump) => normalize('hotmart', { event: 'PURCHASE_APPROVED', data: { product: { name: 'P' }, purchase: { transaction: 'T', order_date: 1792080000000, price: { value: 1, currency_value: 'BRL' }, order_bump } } }).items[0].isBump
  assert.equal(bump({ is_order_bump: true }), false)
  assert.equal(bump({ is_order_bump: true, parent_purchase_transaction: 'HP1' }), true)
  assert.equal(bump(undefined), false)
})
