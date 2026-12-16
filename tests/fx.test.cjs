const assert = require('node:assert'); const fs = require('node:fs'); const ts = require('typescript')
const src = ts.transpileModule(fs.readFileSync('lib/fx.ts', 'utf8'), { compilerOptions: { module: 'CommonJS' } }).outputText
const m = { exports: {} }; new Function('module', 'exports', 'require', src)(m, m.exports, () => ({ db: {}, initDb: async () => {} }))
const rates = [{ date: '2026-12-11', rate: 5.7 }, { date: '2026-12-14', rate: 5.8 }]
assert.equal(m.exports.rateAt(rates, '2026-12-13'), 5.7) // domingo usa sexta
assert.equal(m.exports.rateAt(rates, '2026-12-16'), 5.8)
assert.equal(m.exports.rateAt(rates, '2026-12-01'), 5.7)
assert.equal(m.exports.rateAt([], '2026-12-01'), null)
console.log('fx ok')
