const assert = require('node:assert/strict'); const fs = require('node:fs'); const test = require('node:test'); const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f)
const { masker } = require('../lib/mask-names.ts')

test('Offer names are replaced everywhere they appear', () => {
  const mask = masker([{ name: 'Guía Visual', alias: 'Oferta 1' }, { name: 'Guía Visual + BONOS', alias: 'Oferta 1' }, { name: '+100 Actividades (A4)', alias: 'Oferta 2' }, { name: 'Kit', alias: 'Produto 1' }, { name: 'loja.com/guia', alias: 'página oculta' }])
  assert.equal(mask('Guía Visual + BONOS'), 'Oferta 1')
  assert.equal(mask('guía  visual: ver funil'), 'Oferta 1: ver funil')
  assert.equal(mask('Guía Visual'.normalize('NFD')), 'Oferta 1')
  assert.equal(mask('+100 Actividades (A4), Kit e mais 1'), 'Oferta 2, Produto 1 e mais 1')
  assert.equal(mask('https://loja.com/guia'), 'https://página oculta')
  assert.equal(mask('Kitchen 16-DEZ-HFV'), 'Kitchen 16-DEZ-HFV')
  assert.equal(masker([])('Kit'), 'Kit')
})
