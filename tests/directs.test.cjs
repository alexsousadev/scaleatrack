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
  return new Response(JSON.stringify({ data: [] }))
}

test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

const loja = { igId: '900', pageId: 'pg1', token: 'tok', username: 'loja', name: 'Loja', followers: 5 }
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
  await directs.connectAccount('d1', 'p1', loja)
  assert.equal(await directs.saveAutomation('d1', { profileId: 'p1', keyword: 'ebook', dm: 'Oi {usuario}', reply: 'Enviei', buttonUrl: 'https://a.com' }), null)
  sent.length = 0
  await directs.handleIncoming([comment('c1', 'quero o EBOOK'), comment('c1', 'quero o EBOOK'), comment('c2', 'nada'), comment('c3', 'ebook', '900')])
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0].body.recipient, { comment_id: 'c1' })
  assert.match(sent[0].body.message.attachment.payload.buttons[0].url, /utm_source=ig_direct/)
  assert.match(sent[1].url, /c1\/replies$/)
  assert.equal((await directs.getDirects('d1')).events[0].status, 'enviado')
})

test('DM nao repete para a mesma pessoa no mesmo dia; pausada nao envia', async () => {
  await directs.saveAutomation('d1', { profileId: 'p1', trigger: 'dm', any: true, dm: 'Oi' })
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
  await assert.rejects(() => directs.connectAccount('d1', 'p2', loja), /outro perfil/)
  assert.match(await directs.saveAutomation('d1', { profileId: 'p2', keyword: 'a', dm: 'b' }), /perfil/)
})

test('uma autorizacao conecta os perfis pelo @', async () => {
  for (const [id, handle] of [['a', 'Um'], ['b', 'dois'], ['c', 'outro']]) {
    await db.execute({ sql: `INSERT INTO organic_profiles (id, dashboard_id, handle) VALUES (?, 'd2', ?)`, args: [id, handle] })
  }
  const conta = (n) => ({ ...loja, igId: n, username: n })
  assert.deepEqual(await directs.connectProfiles('d2', 'a', [conta('um'), conta('dois'), conta('tres')]), ['um', 'dois'])
  await assert.rejects(() => directs.connectProfiles('d2', 'c', [conta('um'), conta('dois')]), /@um, @dois/)
})

test('importar cria os perfis que faltam e nao duplica', async () => {
  const conta = (n) => ({ ...loja, igId: `i-${n}`, username: n })
  await db.execute(`INSERT INTO organic_profiles (id, dashboard_id, handle) VALUES ('x', 'd3', 'Ja')`)
  for (let i = 0; i < 2; i++) assert.deepEqual((await directs.importProfiles('d3', [conta('ja'), conta('nova')])).done, ['ja', 'nova'])
  const r = await db.execute(`SELECT handle FROM organic_profiles WHERE dashboard_id = 'd3'`)
  assert.equal(r.rows.length, 2)
})

test('lista tambem as Paginas de portfolio, sem repetir', async () => {
  const page = (id, ig) => ({ id, access_token: 't', instagram_business_account: { id: ig, username: ig } })
  const fake = global.fetch
  global.fetch = async (url) => {
    const u = String(url)
    const body = u.includes('/oauth/access_token') ? { access_token: 'x' }
      : u.includes('/me/accounts') ? { data: [page('1', 'um')] }
      : { data: [{ owned_pages: { data: [page('1', 'um'), page('2', 'dois')] }, client_pages: { data: [{ id: '3' }] } }] }
    return new Response(JSON.stringify(body))
  }
  try {
    assert.deepEqual((await oauth.listAccounts('c', 'https://a.com')).map((a) => a.username), ['um', 'dois'])
  } finally { global.fetch = fake }
})

test('so importa o que foi escolhido, e a lista nao leva tokens', async () => {
  const conta = (n) => ({ ...loja, igId: `p-${n}`, username: n })
  await directs.savePending('d4', [conta('sim'), conta('nao')])
  const lista = await directs.listPending('d4')
  assert.equal(lista.length, 2)
  assert.ok(!JSON.stringify(lista).includes('tok'))
  assert.deepEqual((await directs.importPending('d4', ['p-sim'])).done, ['sim'])
  assert.deepEqual(await directs.listPending('d4'), [])
})

test('editar altera a automacao da propria operacao', async () => {
  const [a] = (await directs.getDirects('d1')).automations
  const input = { profileId: 'p1', keyword: 'novo', dm: 'Oi de novo' }
  assert.equal(await directs.saveAutomation('d1', input, a.id), null)
  assert.equal((await directs.getDirects('d1')).automations.find((x) => x.id === a.id).dm, 'Oi de novo')
  assert.match(await directs.saveAutomation('d1', input, 999999), /não encontrada/)
})

test('versoes da mensagem e da resposta', async () => {
  assert.deepEqual(rules.dmVariants('Oi\nlinha 2\n---\nOla'), ['Oi\nlinha 2', 'Ola'])
  assert.deepEqual(rules.replyVariants('a\n\n b '), ['a', 'b'])
  const vistos = new Set()
  for (let i = 0; i < 100; i++) vistos.add(rules.buildMessage({ dm: 'um\n---\ndois', button_url: '' }, '').text)
  assert.deepEqual([...vistos].sort(), ['dois', 'um'])
  const longa = await directs.saveAutomation('d1', { profileId: 'p1', keyword: 'a', dm: 'x'.repeat(641), buttonUrl: 'https://a.com' })
  assert.match(longa, /640/)
})

test('resposta com --- aceita varias linhas; sem botao a mensagem pode ser maior', async () => {
  assert.deepEqual(rules.replyVariants('a\nb\n---\nc'), ['a\nb', 'c'])
  assert.equal(await directs.saveAutomation('d1', { profileId: 'p1', keyword: 'z', dm: 'x'.repeat(900) }), null)
  assert.match(await directs.saveAutomation('d1', { profileId: 'p1', keyword: 'z', dm: 'é'.repeat(501) }), /1000/)
})

test('{usuario} tambem vale na resposta publica', async () => {
  await directs.saveAutomation('d1', { profileId: 'p1', keyword: 'nomezinho', dm: 'Oi', reply: 'Oi, {usuario}!' })
  sent.length = 0
  await directs.handleIncoming([comment('c-nome', 'nomezinho', '7')])
  assert.equal(sent.at(-1).body.message, 'Oi, @ana!')
})

test('lista quem comentou e nao recebeu; o botao envia uma vez', async () => {
  const conta = { ...loja, igId: '777', username: 'livraria' }
  await directs.connectAccount('d5', 'p5', conta)
  await directs.saveAutomation('d5', { profileId: 'p5', keyword: 'livro', dm: 'Oi' })
  const at = (ms) => new Date(Date.now() - ms).toISOString()
  const comments = [
    { id: 'n1', text: 'quero o livro', username: 'ana', timestamp: at(1000) },
    { id: 'n2', text: 'lindo', username: 'bia', timestamp: at(1000) },
    { id: 'n3', text: 'livro', username: 'livraria', timestamp: at(1000) },
    { id: 'n4', text: 'livro', username: 'velho', timestamp: at(8 * 864e5) },
  ]
  const fake = global.fetch
  global.fetch = async (url, init) => {
    const u = String(url)
    if (!init?.method || init.method === 'GET') {
      if (u.includes('/media?')) return new Response(JSON.stringify({ data: [{ id: 'm', comments: { data: comments } }] }))
      if (u.includes('/n1?')) return new Response(JSON.stringify(comments[0]))
    }
    return fake(url, init)
  }
  try {
    assert.deepEqual((await directs.listMissed('d5', 'p5')).map((c) => c.id), ['n1'])
    sent.length = 0
    await directs.sendMissed('d5', 'p5', 'n1', 'm')
    assert.equal(sent.length, 1)
    assert.deepEqual(await directs.listMissed('d5', 'p5'), [])
    await assert.rejects(() => directs.sendMissed('d5', 'p5', 'n1', 'm'), /já recebeu/)
  } finally { global.fetch = fake }
})
