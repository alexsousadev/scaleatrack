// Refaz a atribuicao das vendas antigas a partir do webhook original. Nao altera valores nem reenvia eventos.
// So preenche o que esta vazio. Previa: node scripts/backfill-attribution.cjs ; gravar: --apply.
require('@next/env').loadEnvConfig(process.cwd())
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename)
const { db, initDb } = require('../lib/db/index.ts')
const { normalize } = require('../lib/orders/index.ts')
const { resolveAdRef } = require('../lib/orders/orders.ts')

const FIELDS = ['src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'account_id', 'campaign_id', 'adset_id', 'ad_id', 'visitor_id', 'fbp', 'fbc']

async function main() {
  await initDb()
  const rows = (await db.execute(`SELECT id, dashboard_id, platform, traffic_source, ${FIELDS.join(', ')}, raw FROM orders WHERE raw IS NOT NULL AND json_valid(raw)`)).rows
  const changes = []
  let skipped = 0
  for (const row of rows) {
    let order
    try { order = normalize(row.platform, JSON.parse(row.raw)) } catch { skipped++; continue }
    if (!order) { skipped++; continue }
    const ref = await resolveAdRef(row.dashboard_id, order.utms, order.clickIds)
    const next = { ...order.utms, account_id: ref.accountId, campaign_id: ref.campaignId, adset_id: ref.adsetId, ad_id: ref.adId, visitor_id: order.visitorId, fbp: order.fbp, fbc: order.fbc }
    const set = {}
    for (const f of FIELDS) if (row[f] == null && next[f]) set[f] = next[f]
    // UTM antiga com sufixo do checkout ("anuncio|123::PAZ...") atrapalha o agrupamento por UTM.
    for (const f of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) if (row[f]?.includes('::') && next[f]) set[f] = next[f]
    if ((!row.traffic_source || row.traffic_source === 'organic') && ref.trafficSource !== 'organic') set.traffic_source = ref.trafficSource
    if (Object.keys(set).length) changes.push({ row, set })
  }
  const count = (f) => changes.filter((c) => c.set[f]).length
  console.log(`${rows.length} vendas analisadas, ${changes.length} a atualizar (campanha: +${count('campaign_id')}, anuncio: +${count('ad_id')}, conta: +${count('account_id')}, origem: +${count('traffic_source')}), ${skipped} sem leitura`)
  if (!process.argv.includes('--apply') || !changes.length) return

  const backup = path.join(require('node:os').homedir(), `scaletrack-atribuicao-${Date.now()}.json`)
  fs.writeFileSync(backup, JSON.stringify(changes.map(({ row, set }) => ({ id: row.id, antes: Object.fromEntries(Object.keys(set).map((k) => [k, row[k]])) }))), { mode: 0o600 })
  const statements = changes.map(({ row, set }) => ({
    sql: `UPDATE orders SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`,
    args: [...Object.values(set), row.id],
  }))
  for (let i = 0; i < statements.length; i += 200) await db.batch(statements.slice(i, i + 200), 'write')
  console.log(`Concluido. Valores anteriores salvos em ${backup}`)
}
main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => db.close())
