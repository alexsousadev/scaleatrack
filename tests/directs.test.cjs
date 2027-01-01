const assert = require('node:assert/strict')
const { createHmac } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scaletrack-directs-'))
process.env.TURSO_DATABASE_URL = `file:${path.join(dir, 't.db')}`
process.env.TURSO_AUTH_TOKEN = ''
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

const { db } = require('../lib/db/index.ts')
const rules = require('../lib/directs/dm-rules.ts')
const directs = require('../lib/directs/directs.ts')
const oauth = require('../lib/directs/oauth.ts')

// Instagram de mentira: nenhum teste sai para a rede.
const sent = []
global.fetch = async (url, init) => {
  if (init?.method === 'POST') sent.push({ url: String(url), body: JSON.parse(init.body) })
  return new Response(JSON.stringify(String(url).includes('fields=user_id') ? { user_id: '900', username: 'loja' } : { data: [] }))
}

test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

const comment = (id, text, fromId = '1') => ({ id, trigger: 'comment', text, fromId, username: 'ana', mediaId: 'm', ownerId: '900' })

test('assinatura e formatos do webhook', () => {
  const sig = 'sha256=' + createHmac('sha256', 's').update('x').digest('hex')
  assert.ok(rules.validSignature('x', sig, 's'))
  assert.ok(!rules.validSignature('y', sig, 's'))
  const value = { id: '1', text: 'oi', from: { id: 'u' } }
  assert.equal(rules.parseIncoming({ object: 'instagram', entry: [{ id: 'o', changes: [{ field: 'comments', value }] }] })[0].id, '1')
  const echo = { sender: { id: 'u' }, message: { mid: '2', is_echo: true } }
  assert.deepEqual(rules.parseIncoming({ object: 'instagram', entry: [{ id: 'o', messaging: [echo] }] }), [])
})

test('link do botao ganha UTM sem apagar a que existe', () => {
  const url = new URL(rules.taggedUrl('https://a.com/p?utm_campaign=minha', 'Cardápio'))
  assert.equal(url.searchParams.get('utm_source'), 'ig_direct')
  assert.equal(url.searchParams.get('utm_campaign'), 'minha')
})

test('comentario com a palavra envia uma vez so', async () => {
  await directs.connectAccount('d1', 'p1', 'tok')
  assert.equal(await directs.createAutomation('d1', { profileId: 'p1', keyword: 'ebook', dm: 'Oi {usuario}', reply: 'Enviei', buttonUrl: 'https://a.com' }), null)
  sent.length = 0
  await directs.handleIncoming([comment('c1', 'quero o EBOOK'), comment('c1', 'quero o EBOOK'), comment('c2', 'nada'), comment('c3', 'ebook', '900')])
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0].body.recipient, { comment_id: 'c1' })
  assert.match(sent[0].body.message.attachment.payload.buttons[0].url, /utm_source=ig_direct/)
  assert.match(sent[1].url, /c1\/replies$/)
  assert.equal((await directs.getDirects('d1')).events[0].status, 'enviado')
})

test('DM nao repete para a mesma pessoa no mesmo dia; pausada nao envia', async () => {
  await directs.createAutomation('d1', { profileId: 'p1', trigger: 'dm', any: true, dm: 'Oi' })
  const msg = (id) => ({ ...comment(id, 'oi'), trigger: 'dm', mediaId: '' })
  sent.length = 0
  await directs.handleIncoming([msg('m1'), msg('m2')])
  assert.equal(sent.length, 1)
  const { automations } = await directs.getDirects('d1')
  for (const a of automations) await directs.toggleAutomation('d1', a.id)
  await directs.handleIncoming([comment('c9', 'ebook', '2'), { ...msg('m3'), fromId: '3' }])
  assert.equal(sent.length, 1)
})

test('login do Instagram: estado assinado e preso ao navegador', () => {
  process.env.IG_APP_SECRET = 's'
  const { state, nonce } = oauth.makeState('d1', 'p1')
  assert.deepEqual(oauth.readState(state, nonce), { dashboardId: 'd1', profileId: 'p1' })
  assert.equal(oauth.readState(state, 'outro'), null)
  assert.equal(oauth.readState(state.slice(0, -2) + 'xx', nonce), null)
})

test('a mesma conta nao conecta em dois perfis; automacao exige perfil conectado', async () => {
  await assert.rejects(() => directs.connectAccount('d1', 'p2', 'tok'), /outro perfil/)
  assert.match(await directs.createAutomation('d1', { profileId: 'p2', keyword: 'a', dm: 'b' }), /perfil/)
})
