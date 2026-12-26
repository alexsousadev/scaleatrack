const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scaletrack-comments-'))
process.env.TURSO_DATABASE_URL = `file:${path.join(dir, 't.db')}`
process.env.TURSO_AUTH_TOKEN = ''
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename)

const { db } = require('../lib/db/index.ts')
const { classifyComment, cleanComments, DEFAULT_COMMENTS } = require('../lib/comments/comments-config.ts')
const { explainCommentError, fetchStoryComments, resolvePageToken } = require('../lib/comments/comments.ts')

test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }) })

test('palavras proibidas e links ocultam', () => {
  const s = { ...DEFAULT_COMMENTS, enabled: true }
  assert.deepEqual(classifyComment('Isso é GOLPE!', s), { hide: 'palavra proibida', reply: false })
  assert.equal(classifyComment('esto es una estafa', s).hide, 'palavra proibida')
  assert.equal(classifyComment('veja em www.site.com', s).hide, 'link externo')
  assert.equal(classifyComment('https://x.co/abc', s).hide, 'link externo')
  assert.equal(classifyComment('adorei', s).hide, null)
  assert.equal(classifyComment('www.site.com', { ...s, hideLinks: false }).hide, null)
})

test('resposta automatica so quando ligada', () => {
  const s = { ...DEFAULT_COMMENTS, enabled: true }
  assert.equal(classifyComment('Cómo compro?', s).reply, false)
  assert.equal(classifyComment('Cómo compro?', { ...s, autoReply: true }).reply, true)
  assert.equal(classifyComment('como compro isso', { ...s, autoReply: true }).reply, true)
  assert.deepEqual(classifyComment('como compro, é golpe', { ...s, autoReply: true }), { hide: 'palavra proibida', reply: false })
})

test('desligado por padrao e limpa entrada ruim', () => {
  assert.equal(cleanComments({}).enabled, false)
  assert.equal(cleanComments(null).words.length > 5, true)
  assert.deepEqual(cleanComments({ words: [' A ', 'a', '', 5] }).words, ['a', '5'])
})

test('resolvePageToken encontra token da pagina em owned_pages e assigned_pages da BM', async () => {
  const graphFn = async (url) => {
    if (url.includes('/me/permissions')) return { data: [{ permission: 'pages_read_engagement', status: 'granted' }] }
    if (url.includes('/me?')) return { metadata: { type: 'system_user' } }
    throw new Error('Meta API: (#100) Object does not exist')
  }
  const graphAllFn = async (url) => {
    if (url.includes('/me/accounts')) return []
    if (url.includes('/me/assigned_pages')) return [{ id: '222', access_token: 'tok-assigned' }]
    if (url.includes('/me/businesses')) {
      return [{ id: 'biz1', owned_pages: { data: [{ id: '111', access_token: 'tok-owned' }] }, client_pages: { data: [] } }]
    }
    return []
  }

  const dirCache = new Map()
  const pageCache = new Map()
  const owned = await resolvePageToken('111', ['user-tok'], [], dirCache, pageCache, graphFn, graphAllFn)
  assert.deepEqual(owned, { token: 'tok-owned', cached: false })

  const assigned = await resolvePageToken('222', ['user-tok'], [], dirCache, pageCache, graphFn, graphAllFn)
  assert.deepEqual(assigned, { token: 'tok-assigned', cached: false })
})

test('resolvePageToken faz fallback para segundo token conectado no dashboard', async () => {
  const graphFn = async (url) => {
    if (url.includes('/me/permissions')) return { data: [] }
    if (url.includes('/me?')) return { metadata: { type: 'user' } }
    throw new Error('Meta API: (#200) Permissions error')
  }
  const graphAllFn = async (url) => {
    if (url.includes('/me/accounts') && url.includes('tok-b')) return [{ id: '999', access_token: 'page-tok-b' }]
    return []
  }

  const res = await resolvePageToken('999', ['tok-a', 'tok-b'], [], new Map(), new Map(), graphFn, graphAllFn)
  assert.deepEqual(res, { token: 'page-tok-b', cached: false })
})

test('resolvePageToken cacheia diretorio por token e evita erro duplicado de pagina', async () => {
  let accountsCalls = 0
  const graphFn = async (url) => {
    if (url.includes('/me/permissions')) return { data: [] }
    if (url.includes('/me?')) return { metadata: { type: 'user' } }
    throw new Error('Meta API: (#200) missing page access')
  }
  const graphAllFn = async (url) => {
    if (url.includes('/me/accounts')) { accountsCalls++; return [] }
    return []
  }

  const dirCache = new Map()
  const pageCache = new Map()
  const first = await resolvePageToken('333', ['tok-x'], [], dirCache, pageCache, graphFn, graphAllFn)
  assert.equal(first.token, null)
  assert.equal(first.cached, false)

  const second = await resolvePageToken('333', ['tok-x'], [], dirCache, pageCache, graphFn, graphAllFn)
  assert.equal(second.token, null)
  assert.equal(second.cached, true)
  assert.doesNotMatch(String(second.error?.message || ''), /sem token da página/i)

  await resolvePageToken('444', ['tok-x'], [], dirCache, pageCache, graphFn, graphAllFn)
  assert.equal(accountsCalls, 1)
})

test('fetchStoryComments faz fallback de campos e para imediatamente em erro 190', async () => {
  const seenFields = []
  const comments = await fetchStoryComments('123_456', 'page-tok', async (url) => {
    const f = new URL(url).searchParams.get('fields')
    seenFields.push(f)
    if (f !== 'id,message,created_time') throw new Error('Meta API: (#10) requires pages_read_user_content')
    return { data: [{ id: 'c1', message: 'bom dia', created_time: '2026-12-21T10:00:00Z' }] }
  })
  assert.equal(comments.length, 1)
  assert.deepEqual(seenFields, [
    'id,message,from{id,name},created_time,is_hidden',
    'id,message,created_time,is_hidden',
    'id,message,created_time',
  ])

  const expiredCalls = []
  await assert.rejects(
    () => fetchStoryComments('123_456', 'page-tok', async (url) => {
      expiredCalls.push(url)
      throw new Error('Meta API: (#190) Error validating access token')
    }),
    /190/,
  )
  assert.equal(expiredCalls.length, 1)
})

test('explainCommentError inclui contexto, 4 permissoes, motivo real e oculta access_token', () => {
  const msg = explainCommentError(
    new Error('Meta API: (#10) missing permission access_token=EAASECRET123&limit=10'),
    { accountName: 'Conta Principal', pageId: '555', step: 'ler comentários' },
  )
  assert.match(msg, /\[Conta Principal · Página 555 · ler comentários\]/)
  assert.match(msg, /pages_show_list/)
  assert.match(msg, /pages_read_engagement/)
  assert.match(msg, /pages_read_user_content/)
  assert.match(msg, /pages_manage_engagement/)
  assert.match(msg, /\(#10\) missing permission/)
  assert.doesNotMatch(msg, /EAASECRET123/)
  assert.match(msg, /access_token=\*\*\*/)
})
