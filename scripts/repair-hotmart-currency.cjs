// Reprocess only monetary fields from the original webhook, without resending CAPI.
// Preview: node scripts/repair-hotmart-currency.cjs; apply: add --apply.
require('@next/env').loadEnvConfig(process.cwd())
const fs = require('node:fs')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, filename)
const { normalizeHotmart } = require('../lib/orders/adapters/hotmart.ts')
const { createClient } = require('@libsql/client')
const db = createClient({ url: process.env.TURSO_DATABASE_URL || 'file:local.db', authToken: process.env.TURSO_AUTH_TOKEN })
async function main() {
  const rows = (await db.execute("SELECT id, currency, gross_cents, net_cents, gateway_fee_cents, tax_cents, raw FROM orders WHERE raw <> 'null' AND raw IS NOT NULL AND json_valid(raw) AND (platform = 'hotmart' OR (platform = 'generic' AND json_extract(raw, '$.data.purchase.transaction') IS NOT NULL))")).rows
  const changes = []
  for (const row of rows) {
    const order = normalizeHotmart(JSON.parse(row.raw))
    if (!order || (row.currency === order.currency && Number(row.gross_cents) === order.grossCents && Number(row.net_cents) === order.netCents && Number(row.gateway_fee_cents) === order.gatewayFeeCents)) continue
    changes.push({ row, order })
  }
  console.log(`${changes.length} pedidos a corrigir`)
  const total = (pick) => (changes.reduce((sum, c) => sum + pick(c), 0) / 100).toFixed(2)
  console.log(`Liquido: ${total((c) => Number(c.row.net_cents))} -> ${total((c) => c.order.netCents)}`)
  if (!process.argv.includes('--apply') || !changes.length) return
  fs.mkdirSync("backups", { recursive: true })
  const backup = `backups/hotmart-moeda-${Date.now()}.json`
  fs.writeFileSync(backup, JSON.stringify(changes.map(({row}) => ({...row, raw: undefined}))), { mode: 0o600 })
  // O painel cria estas colunas ao abrir; aqui garante para quem rodar antes.
  const columns = (await db.execute('PRAGMA table_info(orders)')).rows.map((r) => r.name)
  for (const [name, type] of [['original_currency', 'TEXT'], ['original_net_cents', 'INTEGER']]) if (!columns.includes(name)) await db.execute(`ALTER TABLE orders ADD COLUMN ${name} ${type}`)
  const statements = []
  for (const {row, order} of changes) {
    const tax = Number(row.net_cents) ? Math.round(Number(row.tax_cents) * order.netCents / Number(row.net_cents)) : Number(row.tax_cents)
    statements.push({sql: 'UPDATE orders SET currency = ?, gross_cents = ?, net_cents = ?, gateway_fee_cents = ?, tax_cents = ?, original_currency = ?, original_net_cents = ?, updated_at = datetime(\'now\') WHERE id = ? AND raw = ?', args: [order.currency, order.grossCents, order.netCents, order.gatewayFeeCents, tax, order.original?.currency ?? null, order.original?.netCents ?? null, row.id, row.raw]})
    statements.push({sql: 'UPDATE order_items SET price_cents = ? WHERE order_id = ? AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND raw = ?)', args: [order.grossCents, row.id, row.id, row.raw]})
  }
  await db.batch(statements, 'write')
  console.log(`Correcao concluida. Backup monetario: ${backup}`)
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => db.close())
