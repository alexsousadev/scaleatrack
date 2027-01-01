const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scaletrack-reels-'))
process.env.TURSO_DATABASE_URL = `file:${path.join(dir, 't.db')}`
process.env.TURSO_AUTH_TOKEN = ''
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

const { db } = require('../lib/db/index.ts')
const directs = require('../lib/directs/directs.ts')
const reels = require('../lib/reels/reels.ts')

// Meta de mentira: nenhum teste sai para a rede.
const posts = []
let state = 'FINISHED'
let fbState = { publishing_phase: { status: 'complete' } }
global.fetch = async (url, init) => {
  const u = String(url)
  if (init?.method === 'POST') posts.push({ url: u, body: init.body })
  if (u.includes('/video_reels')) return new Response(JSON.stringify(init.body.includes('start') ? { video_id: 'fbv', upload_url: 'https://rupload.test/fbv' } : { success: true }))
  if (u.includes('/fbv?fields=status')) return new Response(JSON.stringify({ status: fbState }))
  if (u.includes('/me?fields=id')) return new Response(JSON.stringify({ id: 'pg' }))
  const body = u.includes('/media_publish') ? { id: 'midia' }
    : u.includes('video_url=') ? { id: 'cont' }
    : u.includes('status_code') ? { status_code: state }
    : u.includes('permalink') ? { permalink: 'https://instagram.com/reel/x' }
    : { success: true }
  return new Response(JSON.stringify(body))
}
test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

async function program(publishAt, bytes = Buffer.from('video-de-teste')) {
  const id = await reels.createJob('d1', { profileId: 'p1', caption: 'Titulo\nresto', size: bytes.length, publishAt })
  await reels.addChunk('d1', id, 0, bytes)
  await reels.scheduleJob('d1', id, 'https://painel.test')
  return id
}
const job = async (id) => (await reels.listJobs('d1')).find((j) => j.id === id)
const published = () => posts.filter((p) => p.url.includes('/media_publish')).length

test('programa, espera a hora e publica uma vez so', async () => {
  await directs.connectAccount('d1', 'p1', { igId: '900', pageId: 'pg', token: 'tok', username: 'loja', name: 'Loja', followers: 1 })
  const futuro = await program(new Date(Date.now() + 3600e3).toISOString())
  assert.equal(await reels.processDue('https://painel.test', '', 1), 0)
  posts.length = 0
  const agora = await program(new Date(Date.now() - 1000).toISOString())
  await Promise.all([reels.processDue('https://painel.test', '', 1), reels.processDue('https://painel.test', '', 1)])
  assert.equal(published(), 1)
  assert.equal((await job(agora)).status, 'publicado')
  assert.equal((await job(futuro)).status, 'agendado')
  const link = new URL(new URL(posts[0].url).searchParams.get('video_url'))
  assert.equal(link.origin, 'https://painel.test')
  const [id, secret] = link.pathname.split('/').slice(-2)
  assert.equal(id, agora)
  assert.equal(await reels.videoFor(id, secret), undefined) // publicado: o link morre
  const post = await db.execute(`SELECT status, post_url FROM organic_posts WHERE title = 'Titulo' AND status = 'postado'`)
  assert.equal(post.rows.length, 1)
  assert.equal((await db.execute(`SELECT COUNT(*) AS n FROM reel_chunks WHERE job_id = '${agora}'`)).rows[0].n, 0)
})

test('video ainda processando sai na rodada seguinte; erro aparece', async () => {
  posts.length = 0
  state = 'IN_PROGRESS'
  const id = await program(new Date(Date.now() - 1000).toISOString())
  await reels.processDue('https://painel.test', id, 1)
  assert.equal((await job(id)).status, 'processando')
  state = 'FINISHED'
  await reels.processDue('https://painel.test', id, 1)
  assert.equal(published(), 1)
  state = 'ERROR'
  const ruim = await program(new Date(Date.now() - 1000).toISOString())
  await reels.processDue('https://painel.test', ruim, 1)
  assert.equal((await job(ruim)).status, 'erro')
})

test('link do video so abre com a chave e devolve o intervalo pedido', async () => {
  state = 'IN_PROGRESS'
  posts.length = 0
  const bytes = Buffer.alloc(3 * 1024 * 1024 + 10, 7)
  bytes.write('fim!!', 3 * 1024 * 1024)
  const id = await reels.createJob('d1', { profileId: 'p1', size: bytes.length, publishAt: new Date(Date.now() - 1000).toISOString() })
  await reels.addChunk('d1', id, 0, bytes.subarray(0, 3 * 1024 * 1024))
  await reels.addChunk('d1', id, 1, bytes.subarray(3 * 1024 * 1024))
  await reels.scheduleJob('d1', id, 'https://painel.test')
  await reels.processDue('', id, 1) // o relogio interno usa o endereco guardado
  const secret = new URL(posts[0].url).searchParams.get('video_url').split('/').pop()
  assert.equal(await reels.videoFor(id, 'errada'), undefined)
  assert.equal((await reels.videoFor(id, secret)).size, bytes.length)
  const parts = []
  for await (const p of reels.videoBytes(id, 3 * 1024 * 1024 - 2, 3 * 1024 * 1024 + 4)) parts.push(p)
  assert.deepEqual(Buffer.concat(parts), bytes.subarray(3 * 1024 * 1024 - 2, 3 * 1024 * 1024 + 5))
})

const chunks = async (id) => (await db.execute(`SELECT COUNT(*) AS n FROM reel_chunks WHERE job_id = '${id}'`)).rows[0].n

test('facebook: sai junto, e se falhar so ele e repetido', async () => {
  state = 'FINISHED'
  fbState = { processing_phase: { status: 'error', error: { message: 'curto demais' } } }
  posts.length = 0
  const id = await reels.createJob('d1', { profileId: 'p1', caption: 'oi', facebook: true, size: 3, publishAt: new Date(Date.now() - 1000).toISOString() })
  await reels.addChunk('d1', id, 0, Buffer.from('abc'))
  await reels.scheduleJob('d1', id, 'https://painel.test')
  await reels.processDue('', id, 1)
  assert.equal((await job(id)).status, 'publicado')
  assert.equal((await job(id)).fb_status, 'erro')
  assert.match((await job(id)).fb_error, /curto demais/)
  assert.equal(await chunks(id), 1) // o video fica para a nova tentativa
  assert.equal(posts.find((p) => p.url.includes('/pg/video_reels') && p.body.includes('finish')).body.includes('PUBLISHED'), true)
  fbState = { publishing_phase: { status: 'complete' } }
  posts.length = 0
  await reels.retryJob('d1', id, 'https://painel.test')
  await reels.processDue('', id, 1)
  assert.equal(published(), 0) // o Instagram nao sai de novo
  assert.equal(Buffer.from(posts.find((p) => p.url.includes('rupload')).body).toString(), 'abc')
  assert.equal((await job(id)).fb_status, 'publicado')
  assert.equal(await chunks(id), 0)
})

test('upload incompleto nao programa', async () => {
  const id = await reels.createJob('d1', { profileId: 'p1', size: 10, publishAt: new Date().toISOString() })
  await assert.rejects(() => reels.scheduleJob('d1', id, ''), /inteiro/)
})
