const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const ts = require('typescript')

require.extensions['.ts'] = (module, filename) => {
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  module._compile(code, filename)
}

const { NextRequest } = require('next/server')
const { z } = require('zod')
const { route } = require('../lib/http/route.ts')

const post = (body, url = 'http://x/api/t') => new NextRequest(url, { method: 'POST', body })

test('auth cron exige o segredo', async () => {
  process.env.CRON_SECRET = 's3cret'
  const h = route({ auth: 'cron' }, () => ({ ok: true }))
  assert.equal((await h(post())).status, 401)
  const ok = await h(new NextRequest('http://x/api/t', { headers: { authorization: 'Bearer s3cret' } }))
  assert.deepEqual(await ok.json(), { ok: true })
})

test('auth panel barra sem configuracao de senha', async () => {
  delete process.env.PANEL_PASSWORD
  const res = await route({ auth: 'panel' }, () => ({ ok: true }))(post())
  assert.equal(res.status, 503)
})

test('auth panel bloqueia CSRF cross-origin e exige application/json', async () => {
  const panelAuthPath = require.resolve('../lib/auth/panel-auth.ts')
  const routePath = require.resolve('../lib/http/route.ts')
  const origPanelAuth = require.cache[panelAuthPath]
  const origRoute = require.cache[routePath]
  try {
    // panelGuard chama cookies() do Next.js; substitui so neste teste para exercitar o CSRF do route().
    require.cache[panelAuthPath] = {
      id: panelAuthPath,
      filename: panelAuthPath,
      loaded: true,
      exports: { panelGuard: async () => null },
    }
    delete require.cache[routePath]
    const { route: panelRoute } = require('../lib/http/route.ts')
    const h = panelRoute({ auth: 'panel', body: z.object({ ok: z.boolean() }) }, ({ body }) => body)
    const req = (headers = {}, body = '{"ok":true}') =>
      new NextRequest('https://t.meusite.com/api/t', {
        method: 'POST',
        headers,
        body,
      })

    assert.equal((await h(req({ 'sec-fetch-site': 'same-site', origin: 'https://lp.meusite.com', 'content-type': 'application/json' }))).status, 403)
    assert.equal((await h(req({ origin: 'https://evil.example', 'content-type': 'application/json' }))).status, 403)
    assert.equal((await h(req({ 'sec-fetch-site': 'same-origin', origin: 'https://t.meusite.com', 'content-type': 'text/plain' }))).status, 415)
    const ok = await h(req({ 'sec-fetch-site': 'same-origin', origin: 'https://t.meusite.com', 'content-type': 'application/json' }))
    assert.equal(ok.status, 200)
    assert.deepEqual(await ok.json(), { ok: true })
  } finally {
    if (origPanelAuth) require.cache[panelAuthPath] = origPanelAuth
    else delete require.cache[panelAuthPath]
    if (origRoute) require.cache[routePath] = origRoute
    else delete require.cache[routePath]
  }
})

test('JSON invalido e falha de schema viram 400 em portugues', async () => {
  const h = route({ auth: 'none', body: z.object({ n: z.number() }) }, ({ body }) => ({ n: body.n }))
  const bad = await h(post('{nope'))
  assert.equal(bad.status, 400)
  assert.match((await bad.json()).error, /JSON inválido/)
  const wrong = await h(post(JSON.stringify({ n: 'x' })))
  assert.equal(wrong.status, 400)
  assert.match((await wrong.json()).error, /^Dados inválidos: n:/)
  assert.deepEqual(await (await h(post('{"n":3}'))).json(), { n: 3 })
})

test('query validada, params resolvidos e Response devolvida como esta', async () => {
  const h = route(
    { auth: 'none', query: z.object({ id: z.string() }) },
    ({ query, params }) => new Response(`${query.id}:${params.slug}`, { status: 201 }),
  )
  const res = await h(new NextRequest('http://x/api/t?id=7'), { params: Promise.resolve({ slug: 'a' }) })
  assert.equal(res.status, 201)
  assert.equal(await res.text(), '7:a')
  assert.equal((await h(new NextRequest('http://x/api/t'), { params: Promise.resolve({ slug: 'a' }) })).status, 400)
})

test('erros do handler passam por errorResponse', async () => {
  const quiet = console.error
  console.error = () => {}
  try {
    const app = await route({ auth: 'none' }, () => { throw new Error('mensagem do app') })(post())
    assert.deepEqual([app.status, (await app.json()).error], [500, 'mensagem do app'])
    const thrown = await route({ auth: 'none' }, () => { throw new Response('x', { status: 404 }) })(post())
    assert.equal(thrown.status, 404)
    const internal = await route({ auth: 'none' }, () => { throw new TypeError('x is undefined') })(post())
    assert.equal((await internal.json()).error, 'erro interno')
  } finally { console.error = quiet }
})
