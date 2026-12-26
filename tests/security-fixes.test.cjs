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

const { privateIp } = require('../lib/recovery/recovery.ts')
const { validateHookUrl } = require('../lib/outbound.ts')
const { toCsv } = require('../lib/csv.ts')

test('privateIp blocks private, mapped IPv4/IPv6, NAT64, multicast and invalid addresses', () => {
  const blocked = [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '224.0.0.1',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '::ffff:a00:1',
    '0:0:0:0:0:ffff:7f00:1',
    '64:ff9b::127.0.0.1',
    'ff02::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'not-an-ip',
  ]
  for (const ip of blocked) {
    assert.equal(privateIp(ip), true, `expected ${ip} to be blocked`)
  }
  assert.equal(privateIp('8.8.8.8'), false)
  assert.equal(privateIp('2606:4700:4700::1111'), false)
})

test('validateHookUrl rejects IPv4-mapped IPv6 internal targets and allows public HTTPS URLs', () => {
  for (const url of [
    'https://[::ffff:127.0.0.1]/',
    'https://[::ffff:169.254.169.254]/latest/meta-data/',
    'https://[::ffff:10.0.0.1]/',
  ]) {
    assert.throws(() => validateHookUrl(url, 'webhook'), /interno/i, `expected ${url} to be rejected`)
  }
  assert.equal(
    validateHookUrl('https://hooks.slack.com/services/T/B/X', 'slack'),
    'https://hooks.slack.com/services/T/B/X',
  )
  assert.equal(
    validateHookUrl('https://api.telegram.org/bot123/sendMessage', 'telegram'),
    'https://api.telegram.org/bot123/sendMessage',
  )
})

test('toCsv neutralizes formula prefixes while keeping negative formatted numbers', () => {
  const csv = toCsv([
    ['=SUM(A1)', '+cmd', '-1+1', '@SUM', '-12,50'],
  ])
  assert.equal(csv, `"'=SUM(A1)";"'+cmd";"'-1+1";"'@SUM";"-12,50"`)
})
