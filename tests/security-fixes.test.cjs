const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

require.extensions['.ts'] = (module, filename) => {
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  module._compile(code, filename)
}

const { privateIp } = require('../lib/recovery/recovery.ts')
const { validateHookUrl } = require('../lib/outbound.ts')
const { toCsv } = require('../lib/csv.ts')
const { safeRedirectPath } = require('../lib/auth/safe-redirect.ts')
const { redactPayload, redactRawString } = require('../lib/orders/redact.ts')
const { createMemoryRateLimiter } = require('../lib/http/rate-limit.ts')

test('privateIp blocks private, mapped IPv4/IPv6, NAT64, multicast and invalid addresses', () => {
  const blocked = [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '224.0.0.1',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '::ffff:a00:1',
    '0:0:0:0:0:ffff:7f00:1',
    '::7f00:1',
    '::127.0.0.1',
    '2002:7f00:0001::1',
    '100::1',
    '2001:db8::1',
    '2001::1',
    '64:ff9b::127.0.0.1',
    'ff02::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'not-an-ip',
  ]
  for (const ip of blocked) {
    assert.equal(privateIp(ip), true, `expected ${ip} to be blocked`)
  }
  assert.equal(privateIp('8.8.8.8'), false)
  assert.equal(privateIp('2606:4700:4700::1111'), false)
})

test('validateHookUrl rejects IPv4-mapped IPv6 internal targets and allows public HTTPS URLs', () => {
  for (const url of [
    'https://[::ffff:127.0.0.1]/',
    'https://[::ffff:169.254.169.254]/latest/meta-data/',
    'https://[::ffff:10.0.0.1]/',
  ]) {
    assert.throws(() => validateHookUrl(url, 'webhook'), /interno/i, `expected ${url} to be rejected`)
  }
  assert.equal(
    validateHookUrl('https://hooks.slack.com/services/T/B/X', 'slack'),
    'https://hooks.slack.com/services/T/B/X',
  )
  assert.equal(
    validateHookUrl('https://api.telegram.org/bot123/sendMessage', 'telegram'),
    'https://api.telegram.org/bot123/sendMessage',
  )
})

test('toCsv neutralizes formula prefixes while keeping negative formatted numbers', () => {
  const csv = toCsv([
    ['=SUM(A1)', '+cmd', '-1+1', '@SUM', '-12,50'],
  ])
  assert.equal(csv, `"'=SUM(A1)";"'+cmd";"'-1+1";"'@SUM";"-12,50"`)
})

test('safeRedirectPath blocks protocol-relative and dot-segment open redirects', () => {
  const origin = 'https://t.meusite.com'
  for (const bad of [
    '/.//evil.example',
    '/..//evil.example',
    '/a/..//evil.example',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
    'javascript:alert(1)',
  ]) {
    assert.equal(safeRedirectPath(bad, origin), '/dashboard', `expected ${bad} to fall back to /dashboard`)
  }
  assert.equal(safeRedirectPath('/dashboard?a=1#h', origin), '/dashboard?a=1#h')
  assert.equal(safeRedirectPath('/pedidos', origin), '/pedidos')
})

test('redactPayload and redactRawString redact secrets including truncated JSON', () => {
  const nested = redactPayload({ event: 'paid', secret: 'abc', meta: { hottok: 'h1', ok: 'yes' }, arr: [{ apiKey: 'k1' }] })
  assert.deepEqual(nested, { event: 'paid', secret: '[redacted]', meta: { hottok: '[redacted]', ok: 'yes' }, arr: [{ apiKey: '[redacted]' }] })

  const truncated = '{"event":"paid","secret":"s3cr3t-value","tokenCount":12345,"nested":{"password":"pw"'
  const redacted = redactRawString(truncated)
  assert.doesNotMatch(redacted, /s3cr3t-value|12345|"pw"/)
  assert.match(redacted, /"secret":"\[redacted\]"/)
  assert.match(redacted, /"tokenCount":"\[redacted\]"/)
  assert.match(redacted, /"password":"\[redacted\]"/)
})

test('createMemoryRateLimiter enforces per-key limit and caps stored keys', () => {
  const limited = createMemoryRateLimiter(2, 60_000, 3)
  assert.equal(limited('a', 1000), false)
  assert.equal(limited('a', 1000), false)
  assert.equal(limited('a', 1000), true)

  assert.equal(limited('b', 1000), false)
  assert.equal(limited('c', 1000), false)
  // Inserir 'd' expulsa a chave mais antiga ('a'), mantendo o teto de 3 chaves.
  assert.equal(limited('d', 1000), false)
  assert.equal(limited('a', 1000), false)
})

test('t.js ignores accented card/password fields and handles SVG className without throwing', async () => {
  const listeners = {}
  const sent = []
  const store = new Map()
  const session = new Map()
  const mkStorage = (m) => ({
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
  })
  const tag = {
    src: 'https://t.meusite.com/t.js',
    getAttribute: (name) => (name === 'data-id' ? 'dash-1' : null),
  }
  const doc = {
    currentScript: tag,
    readyState: 'complete',
    referrer: '',
    title: 'Teste',
    cookie: '',
    documentElement: { scrollHeight: 1000 },
    head: { appendChild: () => {} },
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { listeners[type] = fn },
  }
  const win = {
    location: { href: 'https://lp.meusite.com/oferta', hostname: 'lp.meusite.com', pathname: '/oferta', protocol: 'https:' },
    addEventListener: () => {},
    crypto: { randomUUID: () => '11111111-2222-4333-8444-555555555555' },
  }
  const context = {
    window: win,
    document: doc,
    location: win.location,
    localStorage: mkStorage(store),
    sessionStorage: mkStorage(session),
    navigator: { language: 'pt-BR', sendBeacon: (_u, blob) => { sent.push(blob); return true } },
    screen: { width: 1280, height: 720 },
    performance: { entries: [], getEntriesByType: () => [] },
    crypto: win.crypto,
    URL,
    Blob,
    setTimeout: () => 0,
    fetch: (url, init) => {
      if (String(url).includes('/api/pixel-config')) {
        return Promise.resolve({
          json: () => Promise.resolve({
            pixels: [{
              browser: false,
              allowedDomain: '',
              initiateCheckout: { type: 'button_css_match', value: 'btn-ic' },
            }],
          }),
        })
      }
      sent.push({ url: String(url), body: JSON.parse(String(init.body)) })
      return Promise.resolve({ ok: true })
    },
  }
  win.document = doc
  win.localStorage = context.localStorage
  win.sessionStorage = context.sessionStorage

  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 't.js'), 'utf8'), context)
  await new Promise((r) => setTimeout(r, 10))

  const makeInput = (opts) => ({
    disabled: false,
    type: opts.type || 'text',
    name: opts.name || '',
    id: opts.id || '',
    placeholder: opts.placeholder || '',
    value: opts.value || '',
    getAttribute: (k) => (k === 'autocomplete' ? opts.autocomplete || '' : null),
  })
  const makeForm = (inputs) => ({
    querySelectorAll: () => inputs,
    hasAttribute: () => false,
  })

  // Campos sensiveis acentuados (PT/ES) e cartao Luhn em type="tel" devem ser ignorados.
  listeners.submit({
    target: makeForm([
      makeInput({ type: 'tel', placeholder: 'Número do cartão', value: '4111111111111111' }),
      makeInput({ type: 'tel', placeholder: 'Cartão de crédito', value: '4532015112830366' }),
      makeInput({ type: 'tel', placeholder: 'Número de tarjeta', value: '5555555555554444' }),
      makeInput({ type: 'text', placeholder: 'Contraseña', value: 'secret12345' }),
      makeInput({ type: 'tel', placeholder: 'Campo numérico', value: '4111111111111111' }),
    ]),
  })
  assert.equal(store.get('_rt_user'), undefined)

  // Telefone valido deve ser capturado normalmente.
  listeners.submit({
    target: makeForm([
      makeInput({ type: 'tel', placeholder: 'WhatsApp / Telefone', value: '(11) 98765-4321' }),
    ]),
  })
  const savedUser = JSON.parse(store.get('_rt_user'))
  assert.equal(savedUser.phone, '(11) 98765-4321')

  // Clique em icone SVG com className = SVGAnimatedString nao lanca TypeError.
  const svgTarget = {
    className: { baseVal: 'btn-ic' },
    getAttribute: () => null,
    matches: () => { throw new Error('invalid selector') },
    closest: (sel) => {
      if (sel === 'a[href]') return null
      throw new Error('invalid selector')
    },
    parentElement: null,
  }
  assert.doesNotThrow(() => listeners.click({ target: svgTarget }))
  assert.ok(sent.some((item) => item && item.body && item.body.type === 'initiate_checkout'))
})
