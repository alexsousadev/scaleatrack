import { ORDER_INTEGRATION_BACKFILL } from '../orders/order-integration-backfill'
import { db } from './client'

/**
 * A Hotmart manda cada order bump como um pedido separado e marca is_order_bump nos dois lados.
 * So o bump traz o codigo do pedido principal: e ele que diz quem e quem.
 */
export async function linkBumps(dashboardId?: string, createdAt?: string) {
  const parentCode = `CASE WHEN json_valid(orders.raw) THEN json_extract(orders.raw, '$.data.purchase.order_bump.parent_purchase_transaction') END`
  if (!dashboardId) {
    // Vendas gravadas antes desta regra tinham o produto principal marcado como bump.
    await db.execute(`UPDATE order_items SET is_bump = 0 WHERE is_bump = 1 AND order_id IN (
      SELECT id FROM orders WHERE ${parentCode} IS NULL
        AND CASE WHEN json_valid(orders.raw) THEN json_extract(orders.raw, '$.data.purchase.order_bump.is_order_bump') END = 1)`)
  }
  await db.execute({
    sql: `UPDATE orders SET parent_id = (
            SELECT p.id FROM orders p WHERE p.dashboard_id = orders.dashboard_id AND p.platform = orders.platform AND p.external_id = ${parentCode})
          WHERE parent_id IS NULL AND ${parentCode} IS NOT NULL
            ${dashboardId ? `AND dashboard_id = ? AND created_at BETWEEN strftime('%Y-%m-%dT%H:%M:%fZ', ?, '-1 day') AND strftime('%Y-%m-%dT%H:%M:%fZ', ?, '+1 day')` : ''}`,
    args: dashboardId ? [dashboardId, createdAt!, createdAt!] : [],
  })
}

/**
 * Manutencao de vendas antigas: nenhuma tela precisa esperar por ela.
 * Roda no maximo a cada 6h (marca em settings), nao a cada instancia nova.
 */
export async function runOrderMaintenance() {
  const claim = await db.execute(`INSERT INTO settings (key, value) VALUES ('maintenance:orders', datetime('now'))
    ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE settings.value < datetime('now', '-6 hours')`)
  if (!claim.rowsAffected) return
  await linkBumps()
  await db.execute(ORDER_INTEGRATION_BACKFILL)
  await db.execute(`DELETE FROM page_metrics WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')`)
}
