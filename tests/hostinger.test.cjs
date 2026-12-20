const assert = require('node:assert/strict')
const test = require('node:test')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(require('node:fs').readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename)
const { hostingerSiteFromUrl, hostingerWebsite } = require('../lib/hostinger.ts')

test('Extracts site domain and builds Hostinger hPanel URL', () => {
  assert.deepEqual(
    hostingerWebsite('https://ateliecriativo.site/diagnosticosabs?utm_source=FB'),
    { site: 'ateliecriativo.site', url: 'https://hpanel.hostinger.com/websites/ateliecriativo.site' },
  )
  assert.equal(hostingerSiteFromUrl('https://www.meusite.com.br/oferta'), 'meusite.com.br')
  assert.equal(hostingerSiteFromUrl('https://lp.meusite.com/oferta'), 'lp.meusite.com')
  assert.equal(hostingerSiteFromUrl('ateliecriativo.site/pagina'), 'ateliecriativo.site')
})

test('Falls back to adLanding when pageUrl is empty or invalid', () => {
  assert.deepEqual(
    hostingerWebsite('', 'https://ateliecriativo.site/oferta'),
    { site: 'ateliecriativo.site', url: 'https://hpanel.hostinger.com/websites/ateliecriativo.site' },
  )
  assert.deepEqual(
    hostingerWebsite('javascript:alert(1)', 'https://www.exemplo.com/lp'),
    { site: 'exemplo.com', url: 'https://hpanel.hostinger.com/websites/exemplo.com' },
  )
})

test('Rejects non-http protocols, localhost, IPs and invalid values', () => {
  for (const value of ['javascript:alert(1)', 'http://localhost:3210/', 'http://127.0.0.1/x', '', 'sem-dominio']) {
    assert.equal(hostingerSiteFromUrl(value), null)
    assert.equal(hostingerWebsite(value), null)
  }
})
