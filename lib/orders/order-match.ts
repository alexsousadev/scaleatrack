import { db } from '../db'
import { typedRows } from '../db/query'
import type { NormalizedOrder } from './adapters'

const PENDING_WINDOW_MS = 72 * 36e5

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const samePhone = (a: string, b: string) => a.length >= 8 && b.length >= 8 && (a === b || a.slice(-9) === b.slice(-9))

const aliasesOf = (order: NormalizedOrder) => [...new Set([order.externalId, ...(order.aliases ?? [])].map((a) => String(a).trim()).filter(Boolean))].slice(0, 12)

/**
 * Procura o pedido que este aviso atualiza, mesmo que a plataforma tenha mandado outro id
 * (checkout no aviso pendente, transacao no pago) ou que a URL (generica x especifica) tenha mudado.
 * Devolve a chave do pedido existente, ou null para seguir como pedido novo. Ambiguidade nunca casa.
 */
export async function findExistingOrder(dashboardId: string, platform: string, order: NormalizedOrder): Promise<{ platform: string; externalId: string } | null> {
  const aliases = aliasesOf(order)
  const marks = aliases.map(() => '?').join(',')
  const rows = typedRows<{ platform: string; external_id: string; gross_cents: number | null }>(await db.execute({
    sql: `SELECT k.platform, k.external_id, o.gross_cents FROM (
            SELECT platform, external_id FROM order_aliases WHERE dashboard_id = ? AND alias IN (${marks})
            UNION SELECT platform, external_id FROM orders WHERE dashboard_id = ? AND external_id IN (${marks})
          ) k LEFT JOIN orders o ON o.dashboard_id = ? AND o.platform = k.platform AND o.external_id = k.external_id`,
    args: [dashboardId, ...aliases, dashboardId, ...aliases, dashboardId],
  }))
  if (rows.some((r) => r.platform === platform && r.external_id === order.externalId)) return null
  // Order bump vem como pedido separado que divide o codigo do pedido (ex.: refId da Cakto) com o principal.
  // Valor diferente = outro produto: casar sobrescreveria o principal e o bump sumiria da conta.
  const found = rows.filter((r) => !r.gross_cents || !order.grossCents || Number(r.gross_cents) === order.grossCents)
  if (found.length === 1) return { platform: found[0].platform, externalId: found[0].external_id }
  if (found.length > 1) return null

  if (order.status !== 'paid') return null
  const email = order.customerEmail?.trim().toLowerCase()
  const phone = digits(order.customerPhone)
  if (!email && phone.length < 8) return null
  const since = new Date(Date.now() - PENDING_WINDOW_MS).toISOString()
  const pending = typedRows<{ platform: string; external_id: string; customer_email: string | null; customer_phone: string | null }>(await db.execute({
    sql: `SELECT platform, external_id, customer_email, customer_phone FROM orders
          WHERE dashboard_id = ? AND status = 'waiting_payment' AND gross_cents = ? AND created_at >= ?`,
    args: [dashboardId, order.grossCents, since],
  }))
  const same = pending.filter((p) =>
    (email && p.customer_email?.trim().toLowerCase() === email) || (phone.length >= 8 && samePhone(digits(p.customer_phone), phone)))
  return same.length === 1 ? { platform: same[0].platform, externalId: same[0].external_id } : null
}

/** Guarda os ids do aviso apontando para o pedido; um id ja ligado a outro pedido continua onde estava. */
export async function saveAliases(dashboardId: string, platform: string, externalId: string, order: NormalizedOrder) {
  const statements = aliasesOf(order).map((alias) => ({
    sql: `INSERT OR IGNORE INTO order_aliases (dashboard_id, alias, platform, external_id) VALUES (?,?,?,?)`,
    args: [dashboardId, alias, platform, externalId],
  }))
  if (statements.length) await db.batch(statements, 'write')
}
