import { normalize } from './adapters'
import { typedRows, type DbRow } from '../db/query'
import { db, initDb } from '../db'
import { integrationPlatform } from './integration-platform'
import { createManualOrder, type ManualOrderInput } from './manual-order'
import { ingestOrder } from './orders'
import { asObject } from '../json'

/** Refaz a leitura e a atribuicao do pedido a partir do webhook original guardado em orders.raw. */
export async function reprocessOrder(dashboardId: string, id: string): Promise<{ ok: true; trafficSource: string } | { error: string }> {
  await initDb()
  const o = typedRows<DbRow>(await db.execute({ sql: `SELECT platform, integration_id, integration_name, raw FROM orders WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] }))[0]
  if (!o) return { error: 'Pedido não encontrado.' }
  let payload: unknown
  try { payload = JSON.parse(String(o.raw ?? '')) } catch { return { error: 'O webhook original não está guardado inteiro, não dá para reprocessar.' } }
  if (asObject(payload).manual === true) {
    const r = await createManualOrder(dashboardId, { ...(payload as ManualOrderInput), sendToMeta: false })
    return { ok: true, trafficSource: r.trafficSource }
  }
  const [kind, hookId] = String(o.integration_id || '').split(':')
  const hook: DbRow | null = hookId ? ((await db.execute({ sql: kind === 'token' ? `SELECT platform, currency FROM api_tokens WHERE id = ?` : `SELECT platform, currency FROM webhooks WHERE id = ?`, args: [hookId] })).rows[0] ?? null) : null
  const order = normalize(integrationPlatform(hook?.platform ?? o.platform, o.integration_name), payload)
  if (!order) return { error: 'O adaptador não reconheceu este webhook.' }
  const r = await ingestOrder(dashboardId, String(o.platform), order, payload, o.integration_id ? { id: String(o.integration_id), name: String(o.integration_name || o.platform), currency: hook?.currency == null ? null : String(hook.currency) } : undefined)
  return { ok: true, trafficSource: r.trafficSource }
}
