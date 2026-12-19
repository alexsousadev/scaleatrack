const assert = require('node:assert'); const test = require('node:test'); const fs = require('node:fs'); const ts = require('typescript')
const src = ts.transpileModule(fs.readFileSync('lib/comments-config.ts', 'utf8'), { compilerOptions: { module: 'CommonJS' } }).outputText
const m = { exports: {} }; new Function('module', 'exports', src)(m, m.exports)
const { classifyComment, cleanComments, DEFAULT_COMMENTS } = m.exports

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
