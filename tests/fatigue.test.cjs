const assert = require('node:assert'); const fs = require('node:fs'); const ts = require('typescript')
const src = ts.transpileModule(fs.readFileSync('lib/creatives/fatigue.ts', 'utf8'), { compilerOptions: { module: 'CommonJS' } }).outputText
const m = { exports: {} }; new Function('module', 'exports', 'require', src)(m, m.exports, () => ({ db: {}, initDb: async () => {}, buildRange: () => ({}) }))
const day = (impressions, clicks, spend = 1000, sales = 0, revenue = 0) => ({ impressions, clicks, spend, sales, revenue })
const base = Array.from({ length: 7 }, () => day(2000, 40))
assert.equal(m.exports.detectFatigue([day(1000, 20), day(1000, 15), day(1000, 10)], base)?.reason, 'ctr')
assert.equal(m.exports.detectFatigue([day(1000, 20), day(1000, 21), day(1000, 10)], base), null)
assert.equal(m.exports.detectFatigue([day(1000, 20), day(1000, 15), day(100, 1)], base), null)
console.log('fatigue ok')
