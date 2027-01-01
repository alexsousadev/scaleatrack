const assert = require('node:assert/strict'); const fs = require('node:fs'); const test = require('node:test'); const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f)
const { createSession, validSession, sameText } = require('../lib/auth/auth-token.ts')

test('Sessions expire, are signed and die when the password changes', async () => {
  process.env.PANEL_PASSWORD = 'senha-a'; process.env.PANEL_AUTH_SECRET = 'segredo'
  const now = Date.parse('2026-12-17T12:00:00Z')
  const token = await createSession(now)
  assert.equal(await validSession(token, now + 864e5), true)
  assert.equal(await validSession(token, now + 31 * 864e5), false)
  const [v, exp, mac] = token.split('.')
  assert.equal(await validSession(`${v}.${Number(exp) + 864e5 * 365}.${mac}`, now), false)
  assert.equal(await validSession(undefined, now), false)
  assert.equal(await validSession('a'.repeat(64), now), false)
  process.env.PANEL_PASSWORD = 'senha-b'
  assert.equal(await validSession(token, now), false)
  delete process.env.PANEL_PASSWORD
  assert.equal(await createSession(now), null)
})

test('Secret comparison checks every character', () => {
  assert.equal(sameText('abc', 'abc'), true)
  assert.equal(sameText('abc', 'abd'), false)
  assert.equal(sameText('abc', 'abcd'), false)
  assert.equal(sameText('', ''), true)
})
