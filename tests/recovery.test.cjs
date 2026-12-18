const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../lib/recovery-plan.ts'), 'utf8')
const mod = { exports: {} }
new Function('module', 'exports', 'require', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports, require)
const { cleanRecovery, dueStep, canSendNow, langOf, paymentInfo, optoutToken, validOptout, buildEmail } = mod.exports

const delays = [1, 24, 48]
const created = '2026-12-17T12:00:00.000Z'
const at = (h) => new Date(Date.parse(created) + h * 3600e3)

// Cada lembrete no seu tempo
assert.equal(dueStep(created, at(0.5), [], delays, true), null)
assert.equal(dueStep(created, at(1), [], delays, true), 1)
assert.equal(dueStep(created, at(5), [1], delays, true), null)
assert.equal(dueStep(created, at(24), [1], delays, true), 2)
assert.equal(dueStep(created, at(48), [1, 2], delays, true), 3)
// Sem link de desconto, o 3o nao existe
assert.equal(dueStep(created, at(50), [1, 2], delays, false), null)
// Agendador parado: manda so o mais recente, nunca volta atras
assert.equal(dueStep(created, at(30), [], delays, true), 2)
assert.equal(dueStep(created, at(30), [3], delays, true), null)
// Pedido velho demais
assert.equal(dueStep(created, at(24 * 8), [], delays, true), null)

// Horario do cliente: 12h UTC = 9h em Sao Paulo (manda), 6h no Mexico (espera)
assert.equal(canSendNow('BR', new Date('2026-12-17T12:00:00Z')), true)
assert.equal(canSendNow('MX', new Date('2026-12-17T12:00:00Z')), false)
assert.equal(canSendNow(null, new Date('2026-12-18T02:00:00Z')), false)

assert.equal(langOf('BR'), 'pt')
assert.equal(langOf('PT'), 'pt')
assert.equal(langOf('MX'), 'es')
assert.equal(langOf(null, 'MXN'), 'es')
assert.equal(langOf(null, 'BRL'), 'pt')

// Inicio marcado uma vez so: desligar e ligar nao alcanca pedidos antigos
const first = cleanRecovery({ enabled: true })
assert.ok(first.startedAt)
const again = cleanRecovery({ enabled: true, startedAt: '2020-01-01T00:00:00Z' }, first)
assert.equal(again.startedAt, first.startedAt)
assert.equal(cleanRecovery({ enabled: false }).startedAt, null)
const bad = cleanRecovery({ delays: [48, 24, 1], fromEmail: 'x', offers: { a: { discountUrl: 'javascript:alert(1)', accessUrl: 'https://a.com/x' } } })
assert.deepEqual(bad.delays, [1, 24, 48])
assert.equal(bad.fromEmail, '')
assert.equal(bad.offers.a.discountUrl, '')
assert.equal(bad.offers.a.accessUrl, 'https://a.com/x')
// Oferta sem modo escolhido nunca manda sozinha
assert.equal(bad.offers.a.mode, 'manual')
assert.equal(cleanRecovery({ offers: { a: { mode: 'auto' }, b: { enabled: false }, c: { mode: 'x' } } }).offers.b.mode, 'off')
assert.equal(cleanRecovery({ offers: { a: { mode: 'auto' } } }).offers.a.mode, 'auto')
assert.equal(cleanRecovery({ offers: { c: { mode: 'x' } } }).offers.c.mode, 'manual')

// Pagamento pelo nome dos campos
const pix = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano'
assert.deepEqual(paymentInfo(JSON.stringify({ data: { payment: { boleto_url: 'https://b.com/1', barcode: '23793.38128 60000.000003 00000.000400 1 84340000010000' } } })),
  { paymentUrl: 'https://b.com/1', pixCode: null, barcode: '23793.38128 60000.000003 00000.000400 1 84340000010000' })
assert.equal(paymentInfo({ pix: { qrcode: pix } }).pixCode, pix)
assert.equal(paymentInfo({ product: { url: 'https://x.com' } }).paymentUrl, null)
assert.equal(paymentInfo('nao e json').paymentUrl, null)

// Descadastro assinado
const tok = optoutToken('Ana@X.com', 's3')
assert.equal(validOptout('ana@x.com', tok, 's3'), true)
assert.equal(validOptout('outra@x.com', tok, 's3'), false)
assert.equal(validOptout('ana@x.com', 'abc', 's3'), false)

// Texto escapado e com o link
const mail = buildEmail({ step: 3, lang: 'pt', name: '<b>Ana Silva', product: 'Guia', method: 'pix', link: 'https://c.com/d', discountLabel: '50% OFF', discountHours: 24, optoutUrl: 'https://s/u', sender: 'Equipe' })
assert.ok(mail.subject.includes('50% OFF'))
assert.ok(mail.html.includes('https://c.com/d'))
assert.ok(mail.html.includes('&lt;b&gt;Ana'))
assert.ok(mail.text.includes('24 horas'))
console.log('recovery ok')
