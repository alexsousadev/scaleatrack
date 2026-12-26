const assert = require('node:assert'); const test = require('node:test'); const fs = require('node:fs'); const ts = require('typescript')
const src = ts.transpileModule(fs.readFileSync('lib/tracking/device.ts', 'utf8'), { compilerOptions: { module: 'CommonJS' } }).outputText
const m = { exports: {} }; new Function('module', 'exports', src)(m, m.exports)
const { parseUserAgent } = m.exports

test('parseUserAgent', () => {
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0'), { os: 'iOS', browser: 'WebView Instagram' })
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (Linux; Android 13; SM-S908B) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0]'), { os: 'Android', browser: 'WebView Facebook' })
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36'), { os: 'Android', browser: 'Chrome' })
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), { os: 'iOS', browser: 'Safari' })
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'), { os: 'Desktop', browser: 'Chrome' })
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36 Edg/120.0'), { os: 'Desktop', browser: 'Outro' })
  assert.deepEqual(parseUserAgent(null), { os: 'Outro', browser: 'Outro' })
})
