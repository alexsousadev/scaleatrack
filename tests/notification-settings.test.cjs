const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../lib/notifications/notification-settings.ts'), 'utf8')
const mod = { exports: {} }
new Function('module', 'exports', 'require', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports, require)
const { cleanSettings, isQuiet, dueSummaryHour, DEFAULT_SETTINGS } = mod.exports

// Silencio que vira a meia-noite
const night = { quietFrom: 22, quietTo: 7 }
assert.deepEqual([21, 22, 23, 0, 6, 7, 12].map((h) => isQuiet(night, h)), [false, true, true, true, true, false, false])
assert.equal(isQuiet({ quietFrom: 13, quietTo: 15 }, 14), true)
assert.equal(isQuiet({ quietFrom: 13, quietTo: 15 }, 15), false)
assert.equal(isQuiet({ quietFrom: null, quietTo: 7 }, 3), false)
assert.equal(isQuiet({ quietFrom: 8, quietTo: 8 }, 8), false)

// Resumo: tolera 1h de atraso, nunca adianta
assert.equal(dueSummaryHour([8, 12], 8), 8)
assert.equal(dueSummaryHour([8, 12], 9), 8)
assert.equal(dueSummaryHour([8, 12], 10), null)
assert.equal(dueSummaryHour([8, 12], 7), null)
assert.equal(dueSummaryHour([], 8), null)

// Entrada invalida volta ao padrao
assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS)
const s = cleanSettings({ sound: 'x', volume: 900, summaryHours: [23, 8, 5], quietFrom: 99, detail: 'campaign' })
assert.deepEqual([s.sound, s.volume, s.summaryHours, s.quietFrom, s.detail], ['cash', 100, [8, 23], null, 'campaign'])
console.log('notification-settings ok')
