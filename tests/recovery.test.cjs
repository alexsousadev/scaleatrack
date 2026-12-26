const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../lib/recovery/recovery-plan.ts'), 'utf8')
const mod = { exports: {} }
new Function('module', 'exports', 'require', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports, require)
const { reminderLink, methodKind, clickTarget, pixLocation, pixStateFromJws, cleanRecovery, dueStep, canSendNow, detectLang, paymentInfo, optoutToken, validOptout, buildEmail, abVariant, hasVariantB } = mod.exports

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

// Idioma: moeda paga vale mais que o pais (Hotmart manda BR para checkout no Mexico)
const hotmartMx = { data: { buyer: { address: { country_iso: 'BR' } }, purchase: { price: { currency_value: 'MXN', value: 209 }, original_offer_price: { currency_value: 'USD' } } } }
assert.equal(detectLang({ country: 'BR', currency: 'BRL', raw: JSON.stringify(hotmartMx) }).lang, 'es')
assert.equal(detectLang({ country: 'BR', currency: 'BRL', raw: { purchase: { price: { currency_value: 'BRL' } } } }).lang, 'pt')
assert.equal(detectLang({ country: 'CO', currency: 'BRL' }).lang, 'es')
assert.equal(detectLang({ country: 'PT', currency: 'EUR' }).lang, 'pt')
assert.equal(detectLang({ country: null, currency: 'BRL' }).lang, 'pt')
assert.equal(detectLang({ country: 'BR', currency: 'BRL' }, 'es').lang, 'es')

// Inicio marcado uma vez so: desligar e ligar nao alcanca pedidos antigos
const first = cleanRecovery({ enabled: true })
assert.ok(first.startedAt)
const again = cleanRecovery({ enabled: true, startedAt: '2020-01-01T00:00:00Z' }, first)
assert.equal(again.startedAt, first.startedAt)
assert.equal(cleanRecovery({ enabled: false }).startedAt, null)
const bad = cleanRecovery({ delays: [48, 24, 1], fromEmail: 'x', offers: { a: { discountUrl: 'javascript:alert(1)' } } })
assert.deepEqual(bad.delays, [1, 24, 48])
assert.equal(bad.fromEmail, '')
assert.equal(bad.offers.a.discountUrl, '')
// Oferta sem modo escolhido nunca manda sozinha
assert.equal(bad.offers.a.mode, 'manual')
assert.equal(cleanRecovery({ offers: { a: { mode: 'auto' }, b: { enabled: false }, c: { mode: 'x' } } }).offers.b.mode, 'off')
assert.equal(cleanRecovery({ offers: { a: { mode: 'auto' } } }).offers.a.mode, 'auto')
assert.equal(cleanRecovery({ offers: { c: { mode: 'x' } } }).offers.c.mode, 'manual')

// Pagamento pelo nome dos campos
const pix = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano'
assert.deepEqual(paymentInfo(JSON.stringify({ data: { payment: { boleto_url: 'https://b.com/1', barcode: '23793.38128 60000.000003 00000.000400 1 84340000010000' } } })),
  { paymentUrl: 'https://b.com/1', pixUrl: null, pixCode: null, barcode: '23793.38128 60000.000003 00000.000400 1 84340000010000' })
assert.equal(paymentInfo({ pix: { qrcode: pix } }).pixCode, pix)
assert.equal(paymentInfo({ product: { url: 'https://x.com' } }).paymentUrl, null)
assert.equal(paymentInfo('nao e json').paymentUrl, null)

// Link do botao: boleto/OXXO reaproveita o comprovante; Pix gera de novo a partir do 2o
const ox = 'https://ebanx.com/print/oxxo?hash=1'
assert.equal(reminderLink(1, 'cashpayment', ox, 'https://chk', 'https://desc'), ox)
assert.equal(reminderLink(2, 'cashpayment', ox, 'https://chk', 'https://desc'), ox)
assert.equal(reminderLink(2, 'boleto', ox, 'https://chk', ''), ox)
assert.equal(reminderLink(3, 'boleto', ox, 'https://chk', 'https://desc'), 'https://desc')
assert.equal(reminderLink(1, 'pix', null, 'https://chk', '', 'https://pix'), 'https://pix')
assert.equal(reminderLink(2, 'pix', 'https://pix', 'https://chk', ''), 'https://chk')
assert.equal(paymentInfo({ payment: { billet_url: ox, billet_barcode: '2900000000028262982026122100242447' } }).barcode, '2900000000028262982026122100242447')

// Tipos de pagamento
assert.deepEqual(['pix', 'boleto', 'cashpayment', 'oxxo', 'spei', 'efecty', 'pse', 'webpay', 'credit_card', 'xyz'].map(methodKind),
  ['pix', 'voucher', 'voucher', 'voucher', 'voucher', 'voucher', 'online', 'online', 'card', 'other'])
// PSE nunca vai para comprovante: vence na hora
assert.equal(reminderLink(2, 'pse', 'https://banco', 'https://chk', ''), 'https://chk')

// Hotmart Pix: pagina do Pix em pix_qrcode, codigo em pix_code
const hp = paymentInfo({ data: { purchase: { payment: { pix_qrcode: 'https://ebanx.com/pix/checkout?hash=1', pix_code: '00020101021226740014br.gov.bcb.pix2552pix.ebanx.com/qr/v2/ABC123456789012345678901234567895204000053039865802BR' } } } })
assert.equal(hp.pixUrl, 'https://ebanx.com/pix/checkout?hash=1')
assert.equal(hp.paymentUrl, null)
assert.equal(pixLocation(hp.pixCode), 'pix.ebanx.com/qr/v2/ABC12345678901234567890123456789')

// Clique: Pix valido mostra a pagina do Pix; vencido vai ao checkout; pago nao passa por aqui
const base = { kind: 'pix', paymentUrl: null, pixUrl: 'https://pg', pixCode: '000201x', checkout: 'https://chk', discountUrl: 'https://desc' }
assert.deepEqual(clickTarget({ ...base, step: 2, pixState: 'valid' }), { type: 'pix' })
assert.deepEqual(clickTarget({ ...base, step: 2, pixState: 'unknown' }), { type: 'pix' })
assert.deepEqual(clickTarget({ ...base, step: 2, pixState: 'expired' }), { type: 'redirect', url: 'https://chk' })
assert.deepEqual(clickTarget({ ...base, step: 3, pixState: 'valid' }), { type: 'redirect', url: 'https://desc' })
assert.deepEqual(clickTarget({ ...base, kind: 'voucher', paymentUrl: 'https://oxxo', step: 2, pixState: 'unknown' }), { type: 'redirect', url: 'https://oxxo' })

// Validade lida do JWS do banco
const jws = (p) => `x.${Buffer.from(JSON.stringify(p)).toString('base64url')}.y`
const now = new Date('2026-12-18T12:00:00Z')
assert.equal(pixStateFromJws(jws({ calendario: { criacao: '2026-12-18T11:30:00Z', expiracao: 3600 } }), now), 'valid')
assert.equal(pixStateFromJws(jws({ calendario: { criacao: '2026-12-18T10:00:00Z', expiracao: 3600 } }), now), 'expired')
assert.equal(pixStateFromJws(jws({ status: 'CONCLUIDA', calendario: { criacao: '2026-12-18T11:59:00Z', expiracao: 3600 } }), now), 'expired')
assert.equal(pixStateFromJws('lixo', now), 'unknown')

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
// Texto editado, variaveis e nome ausente
const tpl = cleanRecovery({ templates: { es: { 1: { subject: 'Hola {nome}, {produto}', body: '¡Hola, {nome}!\n\nCompra {produto}', cta: '' } } } }).templates
assert.equal(tpl.es['1'].cta, 'Completar mi pago')
const es = buildEmail({ step: 1, lang: 'es', templates: tpl, name: null, product: 'Guía', method: 'cashpayment', link: 'https://c.com', optoutUrl: 'https://s/u', sender: 'Taller' })
assert.equal(es.subject, 'Hola, Guía')
assert.ok(es.html.includes('¡Hola!'))
assert.ok(es.html.includes('Si ya pagaste'))

// Teste A/B: sorteio fixo por pedido, 50/50 e so vale com variante B preenchida
const ids = Array.from({ length: 400 }, (_, n) => `order-${n}`)
const bs = ids.filter((id) => abVariant(id) === 'B').length
assert.ok(bs > 150 && bs < 250)
assert.equal(abVariant('order-7'), abVariant('order-7'))
const vs = cleanRecovery({ variants: { pt: { 3: { subject: 'Última chance: {desconto}', discountLabel: '40% OFF' } }, es: { 1: { subject: 'x'.repeat(500) } } } }).variants
assert.equal(hasVariantB(vs.pt['3']), true)
assert.equal(hasVariantB(vs.pt['1']), false)
assert.equal(vs.es['1'].subject.length, 200)
const abMail = (variant) => buildEmail({ step: 3, lang: 'pt', variants: vs, variant, name: 'Ana', product: 'Guia', method: 'pix', link: 'https://c.com', discountLabel: '50% OFF', optoutUrl: 'https://s/u', sender: 'Eq' })
assert.ok(abMail('A').subject.includes('50% OFF') && abMail('A').subject.includes('só por pouco tempo'))
assert.equal(abMail('B').subject, 'Última chance: 40% OFF')
assert.ok(abMail('B').text.includes('40% OFF'))
console.log('recovery ok')
