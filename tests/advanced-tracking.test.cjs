const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

process.env.TURSO_DATABASE_URL ||= 'file::memory:'

const { db, initDb, newId } = require('../lib/db/index.ts')
const {
  normalizeCountry,
  normalizeCity,
  normalizeState,
  normalizeZip,
  hashEmail,
  hashPhone,
  buildPayload,
} = require('../lib/meta/capi.ts')
const { normalize } = require('../lib/orders/adapters/index.ts')
const { normalizeKiwify } = require('../lib/orders/adapters/kiwify.ts')
const {
  rootDomainOf,
  sameRootDomain,
  corsHeaders,
  firstPartyCookieHeaders,
  cleanTrackingDomain,
} = require('../lib/tracking/first-party.ts')
const { findVisit } = require('../lib/orders/orders.ts')
const { offerOfPage } = require('../lib/offers/offer-config.ts')
const { recoverOrderCapi, recoverManualCapi } = require('../lib/meta/capi-recover.ts')
const { normalizeCakto } = require('../lib/orders/adapters/cakto.ts')
const { extractAdTargetsFromDraft, parseCheckoutUrl, parsePastedSaleText } = require('../lib/orders/manual-order-parse.ts')
const { createManualOrder } = require('../lib/orders/manual-order.ts')
const { getAdObjects, buildRange } = require('../lib/metrics.ts')
const { reprocessOrder } = require('../lib/orders/order-reprocess.ts')

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex')

test('normalizadores CAPI padronizam pais, cidade, estado e CEP', () => {
  assert.equal(normalizeCountry('BR'), 'br')
  assert.equal(normalizeCountry('BRA'), 'br')
  assert.equal(normalizeCountry('Brasil'), 'br')
  assert.equal(normalizeCountry('Brazil'), 'br')
  assert.equal(normalizeCountry('Estados Unidos'), 'us')
  assert.equal(normalizeCountry('UK'), 'gb')
  assert.equal(normalizeCountry('Desconhecido XYZ'), null)

  assert.equal(normalizeCity('São Paulo'), 'saopaulo')
  assert.equal(normalizeCity('Belo Horizonte - MG'), 'belohorizontemg')
  assert.equal(normalizeCity('   '), null)

  assert.equal(normalizeState('São Paulo'), 'sp')
  assert.equal(normalizeState('Rio de Janeiro'), 'rj')
  assert.equal(normalizeState('RJ'), 'rj')
  assert.equal(normalizeState('SP'), 'sp')
  assert.equal(normalizeState('Estado Inexistente'), null)

  assert.equal(normalizeZip('01310-100'), '01310100')
  assert.equal(normalizeZip('12.345-678'), '12345678')
  assert.equal(normalizeZip('---'), null)
})

test('buildPayload envia ct, st, zp, country ISO-2, custom_data completo e AddPaymentInfo', () => {
  const payload = buildPayload({
    eventName: 'Purchase',
    eventId: 'evt-1',
    eventTime: 1700000000,
    valueCents: 9700,
    currency: 'BRL',
    orderId: 'ORD-123',
    contentIds: ['prod-1', 'prod-2'],
    contentName: 'Guia Completo',
    numItems: 2,
    email: '  Cliente@Exemplo.com ',
    phone: '(11) 98765-4321',
    city: 'São Paulo',
    state: 'São Paulo',
    zip: '01310-100',
    country: 'Brasil',
    visitorId: 'vis-1',
  }, 'ipv6_fallback_ipv4')

  assert.deepEqual(payload.user_data.em, [sha256('cliente@exemplo.com')])
  assert.deepEqual(payload.user_data.ct, [sha256('saopaulo')])
  assert.deepEqual(payload.user_data.st, [sha256('sp')])
  assert.deepEqual(payload.user_data.zp, [sha256('01310100')])
  assert.deepEqual(payload.user_data.country, [sha256('br')])
  assert.equal(payload.user_data.external_id.length, 2)
  assert.deepEqual(payload.custom_data, {
    value: 97,
    currency: 'BRL',
    order_id: 'ORD-123',
    content_ids: ['prod-1', 'prod-2'],
    content_type: 'product',
    content_name: 'Guia Completo',
    num_items: 2,
  })

  const pi = buildPayload({ eventName: 'AddPaymentInfo', eventId: 'kiwify-pi-1', eventTime: 1700000000, email: 'a@b.com' }, 'no_ip')
  assert.equal(pi.event_name, 'AddPaymentInfo')
  assert.equal(pi.user_data.external_id.length, 1)

  // external_id duplicado quando visitorId === email vira item unico.
  const dup = buildPayload({ eventName: 'Lead', eventId: 'l1', eventTime: 1700000000, email: 'a@b.com', visitorId: 'a@b.com' }, 'no_ip')
  assert.equal(dup.user_data.external_id.length, 1)
})

test('adapter Kiwify normaliza venda paga, pendente, reembolso, abandona carrinho e autodetecta via generic', () => {
  const visitor = '11111111222233334444555566667777'
  const paidPayload = {
    order_id: 'kw-100',
    order_status: 'paid',
    webhook_event_type: 'order_approved',
    payment_method: 'pix',
    installments: 1,
    created_at: '2026-12-01 12:00:00',
    approved_date: '2026-12-01 12:02:00',
    Product: { product_id: 'p1', product_name: 'Curso Teste', product_offer_name: 'Oferta A' },
    Customer: {
      full_name: 'Maria Souza',
      email: 'maria@exemplo.com',
      mobile: '11999998888',
      CPF: '12345678901',
      city: 'Curitiba',
      state: 'Paraná',
      zipcode: '80010-000',
      country: 'BR',
      ip: '177.10.20.30',
    },
    Commissions: {
      charge_amount: 10000,
      kiwify_fee: 890,
      my_commission: 9110,
      currency: 'BRL',
      commissioned_stores: [{ type: 'producer' }],
    },
    TrackingParameters: {
      sck: `rt1-${visitor}-111111-222222-333333-fb`,
      utm_source: 'FB',
    },
  }

  const order = normalizeKiwify(paidPayload)
  assert.ok(order)
  assert.equal(order.externalId, 'kw-100')
  assert.equal(order.status, 'paid')
  assert.equal(order.paymentMethod, 'pix')
  assert.equal(order.grossCents, 10000)
  assert.equal(order.netCents, 9110)
  assert.equal(order.gatewayFeeCents, 890)
  assert.equal(order.currency, 'BRL')
  assert.equal(order.customerCity, 'Curitiba')
  assert.equal(order.customerState, 'Paraná')
  assert.equal(order.customerZip, '80010-000')
  assert.equal(order.customerCountry, 'BR')
  assert.equal(order.visitorId, '11111111222233334444555566667777')
  assert.equal(order.items[0].productId, 'p1')
  assert.equal(order.items[0].productName, 'Curso Teste')

  const viaGeneric = normalize('generic', paidPayload)
  assert.equal(viaGeneric.externalId, 'kw-100')
  assert.equal(viaGeneric.netCents, 9110)

  const pending = normalizeKiwify({ ...paidPayload, order_id: 'kw-101', order_status: 'waiting_payment', webhook_event_type: 'pix_generated' })
  assert.equal(pending.status, 'waiting_payment')

  const refunded = normalizeKiwify({ ...paidPayload, order_id: 'kw-102', order_status: 'refunded', webhook_event_type: 'order_refunded' })
  assert.equal(refunded.status, 'refunded')

  assert.equal(normalizeKiwify({ ...paidPayload, webhook_event_type: 'cart_abandoned', order_status: 'abandoned' }), null)
})

test('first-party calcula rootDomain, CORS com credenciais, cookies seguros e limpa subdominio', () => {
  assert.equal(rootDomainOf('lp.meusite.com.br'), 'meusite.com.br')
  assert.equal(rootDomainOf('t.meusite.com'), 'meusite.com')
  assert.equal(rootDomainOf('localhost:3000'), null)
  assert.equal(rootDomainOf('127.0.0.1'), null)
  assert.equal(rootDomainOf('app-a.vercel.app'), 'app-a.vercel.app')

  const same = sameRootDomain('https://lp.meusite.com.br', 't.meusite.com.br')
  assert.equal(same.same, true)
  assert.equal(same.rootDomain, 'meusite.com.br')
  assert.equal(same.secure, true)

  // Subdominios irmaos em plataforma compartilhada nao sao mesmo first-party.
  const siblingVercel = sameRootDomain('https://site-a.vercel.app', 'site-b.vercel.app')
  assert.equal(siblingVercel.same, false)

  const cross = corsHeaders('https://outro.com', 't.meusite.com.br', { cacheControl: 'public, max-age=300' })
  assert.equal(cross.headers['Access-Control-Allow-Origin'], '*')
  assert.equal(cross.headers['Cache-Control'], 'public, max-age=300')
  assert.equal(cross.headers['Access-Control-Allow-Credentials'], undefined)

  const fp = corsHeaders('https://lp.meusite.com.br', 't.meusite.com.br', { cacheControl: 'public, max-age=300' })
  assert.equal(fp.headers['Access-Control-Allow-Origin'], 'https://lp.meusite.com.br')
  assert.equal(fp.headers['Access-Control-Allow-Credentials'], 'true')
  assert.equal(fp.headers['Cache-Control'], 'private, max-age=300')
  assert.equal(fp.headers.Vary, 'Origin')

  const cookies = firstPartyCookieHeaders('meusite.com.br', true, {
    visitorId: '11111111-2222-3333-4444-555566667777',
    fbp: 'fb.1.1700000000.123456',
    fbc: 'bad;Set-Cookie=evil\r\n',
  })
  assert.equal(cookies.length, 2)
  assert.match(cookies[0], /^_rt_vid=11111111-2222-3333-4444-555566667777; Max-Age=31536000; Path=\/; SameSite=Lax; Domain=\.meusite\.com\.br; Secure$/)
  assert.doesNotMatch(cookies[0], /HttpOnly/i)
  assert.match(cookies[1], /^_fbp=fb\.1\.1700000000\.123456; Max-Age=7776000;/)

  assert.deepEqual(cleanTrackingDomain('https://T.MeuSite.com.br/t.js'), { value: 't.meusite.com.br' })
  assert.deepEqual(cleanTrackingDomain(''), { value: null })
  assert.ok(cleanTrackingDomain('nao valido!').error)
})

test('findVisit casa por email_hash, phone_hash e IP+UA dentro da janela, preservando geo', async () => {
  await initDb()
  const dash = newId()
  const baseMs = Date.parse('2026-12-10T12:00:00.000Z')
  const email = 'lead@exemplo.com'
  const phone = '11988887777'

  await db.batch([
    {
      sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, utm_campaign, fbclid, ip, user_agent, city, state, zip, country, email_hash, phone_hash, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [newId(), dash, 'v-email', 's1', 'Camp|123456', 'fbc-1', '1.1.1.1', 'UA-1', 'São Paulo', 'SP', '01310-100', 'BR', hashEmail(email), null, new Date(baseMs - 2 * 864e5).toISOString()],
    },
    {
      sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, utm_campaign, fbclid, ip, user_agent, city, state, zip, country, email_hash, phone_hash, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [newId(), dash, 'v-phone', 's2', 'Camp|222222', 'fbc-2', '2.2.2.2', 'UA-2', 'Recife', 'PE', '50010-000', 'BR', null, hashPhone(phone, 'BR', 'BRL'), new Date(baseMs - 5 * 864e5).toISOString()],
    },
    {
      sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, utm_campaign, fbclid, ip, user_agent, city, state, zip, country, email_hash, phone_hash, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [newId(), dash, 'v-ipua', 's3', 'Camp|333333', 'fbc-3', '3.3.3.3', 'UA-3', 'Manaus', 'AM', null, 'BR', null, null, new Date(baseMs - 30 * 60e3).toISOString()],
    },
    {
      sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, utm_campaign, fbclid, ip, user_agent, city, state, zip, country, email_hash, phone_hash, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [newId(), dash, 'v-old-ip', 's4', 'Camp|444444', 'fbc-4', '4.4.4.4', 'UA-4', 'Belém', 'PA', null, 'BR', null, null, new Date(baseMs - 90 * 60e3).toISOString()],
    },
  ], 'write')

  const baseOrder = {
    externalId: 'o1',
    status: 'paid',
    grossCents: 1000,
    netCents: 900,
    utms: {},
    items: [],
    createdAt: new Date(baseMs).toISOString(),
  }

  const byEmail = await findVisit(dash, { ...baseOrder, customerEmail: email })
  assert.equal(byEmail?.visitor_id, 'v-email')
  assert.equal(byEmail?.city, 'São Paulo')
  assert.equal(byEmail?.state, 'SP')
  assert.equal(byEmail?.zip, '01310-100')

  const byPhone = await findVisit(dash, { ...baseOrder, customerPhone: '(11) 98888-7777', customerCountry: 'BR' })
  assert.equal(byPhone?.visitor_id, 'v-phone')
  assert.equal(byPhone?.city, 'Recife')

  const byIpUa = await findVisit(dash, { ...baseOrder, customerIp: '3.3.3.3', userAgent: 'UA-3' })
  assert.equal(byIpUa?.visitor_id, 'v-ipua')

  const tooOldIpUa = await findVisit(dash, { ...baseOrder, customerIp: '4.4.4.4', userAgent: 'UA-4' })
  assert.equal(tooOldIpUa, null)
})

test('public/t.js nao suprime PageView no CAPI, passa url no pixel-config e tem fallback de checkout', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 't.js'), 'utf8')
  assert.doesNotMatch(src, /skipCapi/)
  assert.match(src, /identify:\s*identify/)
  assert.match(src, /prepopulate:\s*prepopulate/)
  assert.match(src, /view_content/)
  assert.match(src, /kiwify\\\.com/)
  assert.match(src, /phonenumber/)
  assert.match(src, /&url=' \+ encodeURIComponent\(location\.href\)/)
  assert.match(src, /isCheckoutUrl\(dest\)/)
})

test('offerOfPage resolve oferta ativa pela URL sem diferenciar query ou barra final e evita ambiguidade', async () => {
  await initDb()
  const dash = newId()
  await db.batch([
    { sql: `INSERT INTO offers (id, dashboard_id, name, page_url, status) VALUES (?,?,?,?, 'active')`, args: ['o1', dash, 'Oferta Unica', 'https://meusite.com/produto-a/'] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, page_url, status) VALUES (?,?,?,?, 'active')`, args: ['o2', dash, 'Dup 1', 'https://meusite.com/dup'] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, page_url, status) VALUES (?,?,?,?, 'active')`, args: ['o3', dash, 'Dup 2', 'https://meusite.com/dup/'] },
  ], 'write')

  const hit = await offerOfPage(dash, 'https://www.meusite.com/produto-a?fbclid=123')
  assert.equal(hit?.id, 'o1')
  assert.equal(await offerOfPage(dash, 'https://meusite.com/dup'), null)
  assert.equal(await offerOfPage(dash, 'https://meusite.com/outra'), null)
})

test('recoverOrderCapi e recoverManualCapi validam 7 dias, sem pixel, enriquecem visita e evitam duplicata', async () => {
  await initDb()
  const dash = newId()
  const pixelId = newId()
  const offerId = newId()
  const oldOrderId = newId()
  const orderId = newId()
  const email = 'recuperar@exemplo.com'
  const recentIso = new Date(Date.now() - 864e5).toISOString()
  const oldIso = new Date(Date.now() - 9 * 864e5).toISOString()

  await db.batch([
    { sql: `INSERT INTO dashboards (id, name) VALUES (?, 'Dash Teste')`, args: [dash] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES (?,?, 'Curso Rec', 'active')`, args: [offerId, dash] },
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, customer_name, customer_email, currency, gross_cents, net_cents, created_at)
            VALUES (?,?, 'hotmart', 'HP-OLD', 'paid', 'Ana', ?, 'BRL', 9700, 8900, ?)`, args: [oldOrderId, dash, email, oldIso] },
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, customer_name, customer_email, currency, gross_cents, net_cents, created_at)
            VALUES (?,?, 'hotmart', 'HP-RECENT', 'paid', 'Ana Silva', ?, 'BRL', 9700, 8900, ?)`, args: [orderId, dash, email, recentIso] },
    { sql: `INSERT INTO order_items (id, order_id, dashboard_id, product_name, quantity, price_cents, is_bump)
            VALUES (?,?,?, 'Curso Rec', 1, 9700, 0)`, args: [newId(), orderId, dash] },
    { sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, landing_url, fbp, fbc, ip, user_agent, city, state, zip, country, email_hash, created_at, offer_id)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, args: [newId(), dash, 'vis-rec', 's-rec', 'https://meusite.com/curso', 'fb.1.1.999', 'fb.1.1.abc', '177.1.2.3', 'UA-Rec', 'Campinas', 'SP', '13010-000', 'BR', hashEmail(email), new Date(Date.now() - 864e5 - 300e3).toISOString(), offerId] },
  ], 'write')

  // > 7 dias e recusado
  const tooOld = await recoverOrderCapi(dash, oldOrderId, ['InitiateCheckout'])
  assert.equal(tooOld.ok, false)
  assert.match(tooOld.error, /7 dias/)

  // Sem pixel cadastrado
  const noPixel = await recoverOrderCapi(dash, orderId, ['InitiateCheckout'])
  assert.equal(noPixel.ok, false)
  assert.match(noPixel.error, /Nenhum pixel/)

  // Pixel com token + fetch mockado
  await db.batch([
    { sql: `INSERT INTO pixels (id, dashboard_id, offer_id, name, enabled, send_initiate_checkout, send_value_type) VALUES (?,?,?,?,1,1,'commission')`, args: [pixelId, dash, offerId, 'Pixel Rec'] },
    { sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token) VALUES (?,?,?,?,?)`, args: [newId(), pixelId, '123456789012345', 'Pixel Rec', 'fake-token'] },
  ], 'write')

  const prevFetch = global.fetch
  const sentBodies = []
  global.fetch = async (_url, init) => {
    sentBodies.push(JSON.parse(String(init.body)))
    return { ok: true, status: 200, json: async () => ({ events_received: 1 }) }
  }
  try {
    const recovered = await recoverOrderCapi(dash, orderId, ['InitiateCheckout'])
    assert.equal(recovered.ok, true)
    assert.equal(recovered.sent, 1)
    assert.equal(sentBodies.length, 1)
    assert.equal(sentBodies[0].data[0].event_name, 'InitiateCheckout')
    assert.equal(sentBodies[0].data[0].event_id, 'hotmart-ic-HP-RECENT')
    assert.equal(sentBodies[0].data[0].user_data.fbp, 'fb.1.1.999')
    assert.equal(sentBodies[0].data[0].user_data.fbc, 'fb.1.1.abc')
    assert.ok(sentBodies[0].data[0].user_data.ct)

    // Evento entrou na tabela events para o funil
    const evRows = await db.execute({ sql: `SELECT COUNT(*) AS c FROM events WHERE dashboard_id = ? AND event_id = 'hotmart-ic-HP-RECENT'`, args: [dash] })
    assert.equal(Number(evRows.rows[0].c), 1)

    // Reenvio nao duplica
    const dup = await recoverOrderCapi(dash, orderId, ['InitiateCheckout'])
    assert.equal(dup.ok, true)
    assert.equal(dup.alreadySent, 1)
    assert.equal(dup.sent, 0)

    // Manual dentro de 7 dias enriquece pela visita (email_hash)
    const manual = await recoverManualCapi(dash, {
      eventName: 'InitiateCheckout',
      pixelId,
      eventTimeIso: recentIso,
      email,
      name: 'Ana Silva',
      valueCents: 9700,
      productName: 'Curso Rec',
    })
    assert.equal(manual.ok, true)
    assert.equal(manual.sent, 1)
    assert.equal(sentBodies.length, 2)
    assert.equal(sentBodies[1].data[0].user_data.fbp, 'fb.1.1.999')
  } finally {
    global.fetch = prevFetch
  }

  // Manual > 7 dias e recusado
  const manualOld = await recoverManualCapi(dash, { eventName: 'Purchase', email, eventTimeIso: oldIso })
  assert.equal(manualOld.ok, false)
  assert.match(manualOld.error, /7 dias/)
})

test('normalizeCakto le pix_gerado, commissions, fees, address, checkoutUrl e autodetecta via generic', () => {
  const visitor = '11111111222233334444555566667777'
  const approved = {
    event: 'purchase_approved',
    data: {
      id: 'ck-ord-1',
      refId: 'REF123',
      status: 'paid',
      offer_type: 'main',
      amount: 19.9,
      fees: '3.43',
      paymentMethod: 'credit_card',
      installments: 1,
      commissions: [{ userId: 'u1', type: 'producer', commissionPercentage: 100, commissionValue: 15.48 }],
      address: { city: 'Curitiba', state: 'PR', zipcode: '80010-000', country: 'BR' },
      customer: { name: 'Cliente Teste', email: 'cliente.fake@example.com', phone: '5511900000001' },
      product: { id: 'prod-ck', name: 'Produto Sintetico' },
      checkoutUrl: `https://pay.cakto.com.br/abc123?utm_source=FB&utm_campaign=CAMP%7C111111&utm_content=AD%7C222222&fbclid=FBCLID_FAKE_1&rt_vid=${visitor}`,
      createdAt: '2026-12-19T18:50:00-03:00',
    },
  }

  const order = normalizeCakto(approved)
  assert.ok(order)
  assert.equal(order.externalId, 'ck-ord-1')
  assert.equal(order.status, 'paid')
  assert.equal(order.grossCents, 1990)
  assert.equal(order.netCents, 1548)
  assert.equal(order.gatewayFeeCents, 343)
  assert.equal(order.customerCity, 'Curitiba')
  assert.equal(order.customerState, 'PR')
  assert.equal(order.customerZip, '80010-000')
  assert.equal(order.utms.utm_campaign, 'CAMP|111111')
  assert.equal(order.clickIds.fbclid, 'FBCLID_FAKE_1')
  assert.equal(order.visitorId, visitor)

  const viaGeneric = normalize('generic', approved)
  assert.equal(viaGeneric?.externalId, 'ck-ord-1')
  assert.equal(viaGeneric?.netCents, 1548)

  const pix = normalizeCakto({ event: 'pix_gerado', data: { refId: 'PIX9', amount: 29.9, paymentMethod: 'pix', product: { name: 'P' } } })
  assert.equal(pix?.status, 'waiting_payment')
  assert.equal(pix?.externalId, 'PIX9')

  const boleto = normalizeCakto({ event: 'boleto_gerado', data: { id: 'BOL1', amount: 29.9, paymentMethod: 'boleto' } })
  assert.equal(boleto?.status, 'waiting_payment')

  assert.equal(normalizeCakto({ event: 'checkout_abandonment', data: { customer: { email: 'a@b.com' } } }), null)
})

test('parsePastedSaleText e parseCheckoutUrl lidam com rotulos colados da Cakto', () => {
  const sample = `ID da venda

FAKE123

Status

Pago

E-mail de compra

Não enviado

Valor líquido

R$ 26,42

Produto

Pacote Sintetico Teste

Método de pagamento

PIX

Parcelas

1

URL do Checkout

https://pay.cakto.com.br/xyz?utm_source=FB&utm_campaign=TESTE%7C999111&utm_content=CT1%7C999222&fbclid=TEST_FBCLID&rt_vid=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee

Data de criação

19/12/2026 12:35Nome

Pessoa Exemplo

E-mail

pessoa.fake@example.com

Celular

5511900001234

CPF

00000000000

IP

-Valor base do produto

R$ 28,91

Valor Pago pelo Cliente

R$ 29,90

Taxas da plataforma

R$ 2,49`

  const draft = parsePastedSaleText(sample)
  assert.equal(draft.platform, 'cakto')
  assert.equal(draft.externalId, 'FAKE123')
  assert.equal(draft.status, 'paid')
  assert.equal(draft.productName, 'Pacote Sintetico Teste')
  assert.equal(draft.gross, '29,90')
  assert.equal(draft.net, '26,42')
  assert.equal(draft.fee, '2,49')
  assert.equal(draft.paymentMethod, 'pix')
  assert.equal(draft.installments, '1')
  assert.equal(draft.createdAtLocal, '2026-12-19T12:35')
  assert.equal(draft.customerName, 'Pessoa Exemplo')
  assert.equal(draft.customerEmail, 'pessoa.fake@example.com')
  assert.equal(draft.customerPhone, '5511900001234')
  assert.equal(draft.customerDoc, '00000000000')

  const urlParsed = parseCheckoutUrl(draft.checkoutUrl)
  assert.equal(urlParsed.platform, 'cakto')
  assert.equal(urlParsed.utms.utm_campaign, 'TESTE|999111')
  assert.equal(urlParsed.clickIds.fbclid, 'TEST_FBCLID')
  assert.equal(urlParsed.visitorId, 'aaaaaaaabbbbccccddddeeeeeeeeeeee')
})

test('createManualOrder grava pedido com fbc/rt_vid, casa visita e dispara IC + Purchase na Meta', async () => {
  await initDb()
  const dash = newId()
  const pixelId = newId()
  const offerId = newId()
  const visitor = '12345678123412341234123412345678'
  const recent = new Date(Date.now() - 864e5).toISOString()

  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES (?, 'Dash Manual', 'BRL', -3)`, args: [dash] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, status) VALUES (?,?, 'Oferta Manual', 'active')`, args: [offerId, dash] },
    { sql: `INSERT INTO pixels (id, dashboard_id, offer_id, name, enabled, send_initiate_checkout, send_value_type) VALUES (?,?,?,?,1,1,'commission')`, args: [pixelId, dash, offerId, 'Pixel Manual'] },
    { sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token) VALUES (?,?,?,?,?)`, args: [newId(), pixelId, '999888777666555', 'Pixel Manual', 'fake-token'] },
    { sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, fbp, city, state, country, created_at, offer_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      args: [newId(), dash, visitor, 's-man', 'fb.1.1.555', 'Salvador', 'BA', 'BR', new Date(Date.now() - 864e5 - 120e3).toISOString(), offerId] },
  ], 'write')

  const prevFetch = global.fetch
  const sent = []
  global.fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init.body)))
    return { ok: true, status: 200, json: async () => ({ events_received: 1 }) }
  }
  try {
    const created = await createManualOrder(dash, {
      platform: 'cakto',
      externalId: 'MAN-1',
      status: 'paid',
      productName: 'Oferta Manual',
      gross: '19,90',
      net: '15,48',
      fee: '3,43',
      paymentMethod: 'credit_card',
      installments: 1,
      createdAtIso: recent,
      customerName: 'Teste Manual',
      customerEmail: 'manual@example.com',
      customerPhone: '5511900009999',
      checkoutUrl: `https://pay.cakto.com.br/xyz?utm_source=FB&utm_campaign=C%7C111111&fbclid=FB_MAN_1&rt_vid=${visitor}`,
      sendToMeta: true,
    })

    assert.equal(created.ok, true)
    assert.equal(created.capi.ok, true)
    assert.equal(created.capi.sent, 2)
    const names = sent.map((s) => s.data[0].event_name).sort()
    assert.deepEqual(names, ['InitiateCheckout', 'Purchase'])
    const purchase = sent.find((s) => s.data[0].event_name === 'Purchase').data[0]
    assert.match(purchase.user_data.fbc, /^fb\.1\.\d+\.FB_MAN_1$/)
    assert.equal(purchase.user_data.fbp, 'fb.1.1.555')
    assert.ok(purchase.user_data.ct)
    assert.equal(purchase.custom_data.value, 15.48)

    const saved = await db.execute({ sql: `SELECT fbc, net_cents, gateway_fee_cents, visitor_id FROM orders WHERE id = ?`, args: [created.orderId] })
    assert.match(String(saved.rows[0].fbc), /^fb\.1\.\d+\.FB_MAN_1$/)
    assert.equal(Number(saved.rows[0].net_cents), 1548)
    assert.equal(Number(saved.rows[0].gateway_fee_cents), 343)
    assert.equal(String(saved.rows[0].visitor_id), visitor)
  } finally {
    global.fetch = prevFetch
  }
})

test('parsePastedSaleText sem URL do Checkout le UTMs soltas e origem Anuncios da Meta', () => {
  const sample = `ID da venda

NOURL1

Status

Pago

Valor líquido

R$ 20,00

Produto

Guia Teste Sem URL

Método de pagamento

PIX

Origem

Novo
Anúncios da Meta

CAMP-SEM-URL | AD-SEM-URL

utm_source

FB

utm_campaign

Não informado

utm_medium

-

utm_content

Não informado

utm_term

Instagram_Feed

sck

Não informado

Data de criação

20/12/2026 10:15Nome

Pessoa Sem URL

Valor Pago pelo Cliente

R$ 25,00`

  const draft = parsePastedSaleText(sample)
  assert.equal(draft.externalId, 'NOURL1')
  assert.equal(draft.campaignHint, 'CAMP-SEM-URL')
  assert.equal(draft.adHint, 'AD-SEM-URL')
  assert.equal(draft.utms?.utm_campaign, 'CAMP-SEM-URL')
  assert.equal(draft.utms?.utm_content, 'AD-SEM-URL')
  assert.equal(draft.utms?.utm_source, 'FB')
  assert.equal(draft.utms?.utm_term, 'Instagram_Feed')
  assert.equal(draft.utms?.utm_medium, undefined)
  assert.equal(draft.utms?.sck, undefined)

  const targets = extractAdTargetsFromDraft({ checkoutUrl: '', utms: draft.utms })
  assert.equal(targets.campaignName, 'CAMP-SEM-URL')
  assert.equal(targets.adName, 'AD-SEM-URL')
  assert.equal(targets.campaignId, null)
  assert.equal(targets.trafficSource, 'meta')
})

test('createManualOrder vincula campanha/conjunto/anuncio explicito, sobrescreve pedido solto e conta em getAdObjects', async () => {
  await initDb()
  const dash = newId()
  const accId = '900111'
  const campId = '120200000000000001'
  const adsetId = '120200000000000002'
  const adId = '120200000000000003'
  const otherCampId = '120200000000000099'
  const otherAdId = '120200000000000098'
  const day = '2026-12-19'
  const orderIso = '2026-12-19T15:00:00.000Z'

  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES (?, 'Dash Vinculo', 'BRL', -3)`, args: [dash] },
    { sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, enabled) VALUES (?,?, 'meta', ?, 'Conta Teste', 1)`, args: [newId(), dash, accId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, name, status, effective_status) VALUES (?, 'meta', 'campaign', ?, ?, ?, '19-DEZ-TESTE', 'ACTIVE', 'ACTIVE')`, args: [dash, campId, accId, campId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, name, status, effective_status) VALUES (?, 'meta', 'adset', ?, ?, ?, ?, 'CJ-1', 'ACTIVE', 'ACTIVE')`, args: [dash, adsetId, accId, campId, adsetId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, ad_id, name, status, effective_status) VALUES (?, 'meta', 'ad', ?, ?, ?, ?, ?, 'AD-1', 'ACTIVE', 'ACTIVE')`, args: [dash, adId, accId, campId, adsetId, adId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, name, status, effective_status) VALUES (?, 'meta', 'campaign', ?, ?, ?, 'OUTRA-CAMP', 'ACTIVE', 'ACTIVE')`, args: [dash, otherCampId, accId, otherCampId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, ad_id, name, status, effective_status) VALUES (?, 'meta', 'ad', ?, ?, ?, '120200000000000097', ?, 'AD-OUTRO', 'ACTIVE', 'ACTIVE')`, args: [dash, otherAdId, accId, otherCampId, otherAdId] },
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, currency, gross_cents, net_cents, traffic_source, created_at) VALUES (?,?, 'cakto', 'EXP-1', 'paid', 'BRL', 2990, 2642, 'organic', ?)`, args: [newId(), dash, orderIso] },
  ], 'write')

  // Rejeita anuncio que nao pertence a campanha escolhida
  await assert.rejects(
    () => createManualOrder(dash, {
      platform: 'cakto',
      externalId: 'BAD-LINK',
      productName: 'Produto X',
      net: '20,00',
      campaignId: campId,
      adId: otherAdId,
      sendToMeta: false,
    }),
    /não pertence à campanha/,
  )

  const created = await createManualOrder(dash, {
    platform: 'cakto',
    externalId: 'EXP-1',
    status: 'paid',
    productName: 'Produto X',
    gross: '29,90',
    net: '26,42',
    createdAtIso: orderIso,
    campaignId: campId,
    adsetId,
    adId,
    sendToMeta: false,
  })
  assert.equal(created.trafficSource, 'meta')
  assert.equal(created.accountId, accId)
  assert.equal(created.campaignId, campId)
  assert.equal(created.campaignName, '19-DEZ-TESTE')
  assert.equal(created.adsetId, adsetId)
  assert.equal(created.adId, adId)
  assert.equal(created.adName, 'AD-1')

  const row = (await db.execute({ sql: `SELECT traffic_source, account_id, campaign_id, adset_id, ad_id, utm_campaign, utm_content FROM orders WHERE id = ?`, args: [created.orderId] })).rows[0]
  assert.equal(row.traffic_source, 'meta')
  assert.equal(row.account_id, accId)
  assert.equal(row.campaign_id, campId)
  assert.equal(row.adset_id, adsetId)
  assert.equal(row.ad_id, adId)
  assert.equal(row.utm_campaign, `19-DEZ-TESTE|${campId}`)
  assert.equal(row.utm_content, `AD-1|${adId}`)

  const range = buildRange(day, day, -3)
  const camps = await getAdObjects(dash, 'campaign', range)
  const sets = await getAdObjects(dash, 'adset', range)
  const ads = await getAdObjects(dash, 'ad', range)
  assert.equal(camps.find((c) => c.id === campId)?.approvedOrders, 1)
  assert.equal(camps.find((c) => c.id === campId)?.revenue, 2642)
  assert.equal(sets.find((s) => s.id === adsetId)?.approvedOrders, 1)
  assert.equal(ads.find((a) => a.id === adId)?.approvedOrders, 1)
})

test('createManualOrder casa campanha/anuncio por nome nas UTMs e reprocessOrder funciona em pedido manual', async () => {
  await initDb()
  const dash = newId()
  const accId = '900222'
  const campId = '120200000000000101'
  const adsetId = '120200000000000102'
  const adId = '120200000000000103'

  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES (?, 'Dash Nome', 'BRL', -3)`, args: [dash] },
    { sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, enabled) VALUES (?,?, 'meta', ?, 'Conta Nome', 1)`, args: [newId(), dash, accId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, name, status, effective_status) VALUES (?, 'meta', 'campaign', ?, ?, ?, '19-DEZ-FG', 'ACTIVE', 'ACTIVE')`, args: [dash, campId, accId, campId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, name, status, effective_status) VALUES (?, 'meta', 'adset', ?, ?, ?, ?, '19-DEZ-FG-CJ', 'ACTIVE', 'ACTIVE')`, args: [dash, adsetId, accId, campId, adsetId] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, ad_id, name, status, effective_status) VALUES (?, 'meta', 'ad', ?, ?, ?, ?, ?, '19-DEZ-FG-CT3', 'ACTIVE', 'ACTIVE')`, args: [dash, adId, accId, campId, adsetId, adId] },
  ], 'write')

  const created = await createManualOrder(dash, {
    platform: 'cakto',
    externalId: 'BYNAME-1',
    productName: 'Produto Nome',
    net: '15,48',
    utms: { utm_source: 'FB', utm_campaign: '19-DEZ-FG', utm_content: '19-DEZ-FG-CT3' },
    sendToMeta: false,
  })
  assert.equal(created.trafficSource, 'meta')
  assert.equal(created.campaignId, campId)
  assert.equal(created.adsetId, adsetId)
  assert.equal(created.adId, adId)
  assert.equal(created.accountId, accId)

  const rep = await reprocessOrder(dash, created.orderId)
  assert.deepEqual(rep, { ok: true, trafficSource: 'meta' })
})

test('recoverOrderCapi acha pixel exclusivo da oferta via campaign_id quando nome do produto tem prefixo', async () => {
  await initDb()
  const dash = newId()
  const offerId = newId()
  const pixelId = newId()
  const campId = '120200000000000201'
  const orderId = newId()
  const recentIso = new Date(Date.now() - 864e5).toISOString()

  await db.batch([
    { sql: `INSERT INTO dashboards (id, name, currency, tz_offset) VALUES (?, 'Dash Pixel Camp', 'BRL', -3)`, args: [dash] },
    { sql: `INSERT INTO offers (id, dashboard_id, name, products, status) VALUES (?,?, 'Oferta X', '[]', 'active')`, args: [offerId, dash] },
    { sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, name, status, effective_status) VALUES (?, 'meta', 'campaign', ?, 'acc-x', ?, 'CAMP-X', 'ACTIVE', 'ACTIVE')`, args: [dash, campId, campId] },
    { sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) VALUES (?,?, 'campaign', ?)`, args: [dash, campId, offerId] },
    { sql: `INSERT INTO pixels (id, dashboard_id, offer_id, name, enabled, send_initiate_checkout, send_value_type) VALUES (?,?,?,?,1,1,'commission')`, args: [pixelId, dash, offerId, 'Pixel Exclusivo X'] },
    { sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token) VALUES (?,?,?,?,?)`, args: [newId(), pixelId, '777666555444333', 'Pixel Exclusivo X', 'fake-token'] },
    { sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, customer_email, currency, gross_cents, net_cents, campaign_id, created_at) VALUES (?,?, 'cakto', 'PX-CAMP-1', 'paid', 'comprador@example.com', 'BRL', 1990, 1548, ?, ?)`, args: [orderId, dash, campId, recentIso] },
    { sql: `INSERT INTO order_items (id, order_id, dashboard_id, product_name, quantity, price_cents, is_bump) VALUES (?,?,?, 'Pacote Completo Oferta X', 1, 1990, 0)`, args: [newId(), orderId, dash] },
  ], 'write')

  const prevFetch = global.fetch
  const sent = []
  global.fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init.body)))
    return { ok: true, status: 200, json: async () => ({ events_received: 1 }) }
  }
  try {
    const res = await recoverOrderCapi(dash, orderId, ['InitiateCheckout', 'Purchase'])
    assert.equal(res.ok, true)
    assert.equal(res.sent, 2)
    assert.equal(sent.length, 2)
  } finally {
    global.fetch = prevFetch
  }
})
