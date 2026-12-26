// Aplica as migracoes pendentes do banco (TURSO_DATABASE_URL ou ./local.db). Uso: npm run migrate
for (const f of ['.env.local', '.env']) { try { process.loadEnvFile(f) } catch {} }
const fs = require('node:fs')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename)
const { db } = require('../lib/db/client.ts')
const { runMigrations } = require('../lib/db/migrations/index.ts')

runMigrations(db)
  .then((applied) => console.log(applied.length ? `Migracoes aplicadas: ${applied.join(', ')}` : 'Banco ja esta atualizado.'))
  .catch((e) => { console.error('Falha na migracao:', e?.message || e); process.exitCode = 1 })
  .finally(() => db.close())
