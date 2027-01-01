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
