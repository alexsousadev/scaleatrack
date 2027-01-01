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

const { metaRequest, MetaApiError, GRAPH, VIDEO_GRAPH } = require('../lib/meta/client.ts')
const noSleep = async () => {}

test('GRAPH e VIDEO_GRAPH usam a mesma versao', () => {
  const v = GRAPH.split('/').pop()
  assert.equal(VIDEO_GRAPH, `https://graph-video.facebook.com/${v}`)
})

test('GET repete 5xx e rede, e devolve o JSON', async (t) => {
  let n = 0
  t.mock.method(globalThis, 'fetch', async () => {
    n++
    if (n === 1) throw new Error('boom')
    if (n === 2) return Response.json({ error: { message: 'x' } }, { status: 503 })
    return Response.json({ ok: 1 })
  })
  assert.deepEqual(await metaRequest('https://x/y', { sleep: noSleep }), { ok: 1 })
  assert.equal(n, 3)
})

test('POST nao repete 5xx nem rede, mas repete limite de taxa', async (t) => {
  let n = 0
  t.mock.method(globalThis, 'fetch', async () => { n++; return Response.json({ error: { message: 'down' } }, { status: 500 }) })
  await assert.rejects(metaRequest('https://x/y', { method: 'POST', body: new URLSearchParams(), sleep: noSleep }), (e) => e.status === 500 && n === 1)
  n = 0
  t.mock.method(globalThis, 'fetch', async () => { n++; return n < 3 ? Response.json({ error: { code: 613, message: 'rate' } }, { status: 400 }) : Response.json({ id: '1' }) })
  assert.deepEqual(await metaRequest('https://x/y', { method: 'POST', body: new URLSearchParams(), sleep: noSleep }), { id: '1' })
  assert.equal(n, 3)
})

test('erro tipado traz codigo, subcodigo e fbtrace_id e nao repete 4xx comum', async (t) => {
  let n = 0
  t.mock.method(globalThis, 'fetch', async () => { n++; return Response.json({ error: { message: 'm', code: 100, error_subcode: 33, fbtrace_id: 'AB', error_user_msg: 'u' } }, { status: 400 }) })
  await assert.rejects(metaRequest('https://x/y', { sleep: noSleep }), (e) => {
    assert.ok(e instanceof MetaApiError)
    assert.deepEqual([e.status, e.code, e.subcode, e.fbtraceId, e.userMessage, e.message], [400, 100, 33, 'AB', 'u', 'm'])
    return true
  })
  assert.equal(n, 1)
})
