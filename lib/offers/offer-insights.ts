import { db } from '../db'
import type { Range } from '../metrics'
import { offerIds, offerOfProduct, type Offer } from './offer-config'
import type { DbRow } from '../db/query'

const n = (v: unknown) => Number(v || 0)

/** Visitantes por pagina de vendas (sem querystring), com funil ate a compra. Pedido liga ao visitante por visitor_id. */
export async function pageTest(dashboardId: string, offer: Offer, range: Range) {
  const ids = JSON.stringify(offerIds(offer))
  const r = await db.execute({
    sql: `WITH first AS (
            SELECT visitor_id, landing_url AS u, MIN(created_at) AS at FROM visits
            WHERE dashboard_id = ? AND offer_id IN (SELECT value FROM json_each(?)) AND created_at BETWEEN ? AND ? AND landing_url IS NOT NULL AND landing_url <> ''
            GROUP BY visitor_id),
          pg AS (SELECT visitor_id, rtrim(substr(u, 1, min(instr(u || '?', '?'), instr(u || '#', '#')) - 1), '/') AS page FROM first)
          SELECT page, COUNT(*) AS visitors,
            SUM(EXISTS (SELECT 1 FROM events e WHERE e.dashboard_id = ? AND e.visitor_id = pg.visitor_id AND e.type = 'initiate_checkout' AND e.created_at BETWEEN ? AND ?)) AS ic,
            SUM(EXISTS (SELECT 1 FROM orders o WHERE o.dashboard_id = ? AND o.visitor_id = pg.visitor_id AND o.parent_id IS NULL AND o.status = 'paid' AND o.created_at BETWEEN ? AND ?)) AS buyers,
            COALESCE(SUM((SELECT SUM(o.net_cents + COALESCE((SELECT SUM(c.net_cents) FROM orders c WHERE c.parent_id = o.id AND c.status = 'paid'), 0))
                          FROM orders o WHERE o.dashboard_id = ? AND o.visitor_id = pg.visitor_id AND o.parent_id IS NULL AND o.status = 'paid' AND o.created_at BETWEEN ? AND ?)), 0) AS revenue
          FROM pg WHERE page <> '' GROUP BY page ORDER BY visitors DESC LIMIT 20`,
    args: [dashboardId, ids, range.fromUtc, range.toUtc, dashboardId, range.fromUtc, range.toUtc, dashboardId, range.fromUtc, range.toUtc, dashboardId, range.fromUtc, range.toUtc],
  })
  return r.rows.map((p) => {
    const visitors = n(p.visitors)
    return {
      page: String(p.page), visitors, ic: n(p.ic), buyers: n(p.buyers), revenue: n(p.revenue),
      icRate: visitors ? n(p.ic) / visitors : 0, conversion: visitors ? n(p.buyers) / visitors : 0, rpv: visitors ? Math.round(n(p.revenue) / visitors) : 0,
    }
  })
}

/** Quantos pedidos principais da oferta levaram cada bump, e quanto de receita e lucro vem deles. */
export async function bumpStats(dashboardId: string, offer: Offer, range: Range) {
  const names = await db.execute({ sql: `SELECT DISTINCT product_name FROM order_items WHERE dashboard_id = ? AND is_bump = 0`, args: [dashboardId] })
  const products = names.rows.map((r) => String(r.product_name)).filter((p) => offerOfProduct([offer], p))
  const empty = { mainOrders: 0, mainRevenue: 0, mainProfit: 0, bumps: [] as any[], bumpRevenue: 0, bumpProfit: 0, bumpShare: 0 }
  if (!products.length) return empty
  const main = `o.dashboard_id = ? AND o.parent_id IS NULL AND o.status = 'paid' AND o.created_at BETWEEN ? AND ?
                AND EXISTS (SELECT 1 FROM order_items m WHERE m.order_id = o.id AND m.is_bump = 0 AND m.product_name IN (SELECT value FROM json_each(?)))`
  const a = [dashboardId, range.fromUtc, range.toUtc, JSON.stringify(products)]
  const [totals, bumps] = await Promise.all([
    db.execute({ sql: `SELECT COUNT(*) AS orders, SUM(o.net_cents) AS revenue, SUM(o.net_cents - o.cost_cents - o.tax_cents) AS profit FROM orders o WHERE ${main}`, args: a }),
    db.execute({
      sql: `SELECT bump, COUNT(DISTINCT main_id) AS orders, SUM(revenue) AS revenue, SUM(profit) AS profit FROM (
              SELECT i.product_name AS bump, o.id AS main_id, c.net_cents AS revenue, c.net_cents - c.cost_cents - c.tax_cents AS profit
              FROM orders o JOIN orders c ON c.parent_id = o.id AND c.status = 'paid'
              JOIN (SELECT order_id, MIN(product_name) AS product_name FROM order_items GROUP BY order_id) i ON i.order_id = c.id
              WHERE ${main}
              UNION ALL
              SELECT i.product_name, o.id,
                     o.net_cents * (i.price_cents * i.quantity) * 1.0 / NULLIF((SELECT SUM(t.price_cents * t.quantity) FROM order_items t WHERE t.order_id = o.id), 0),
                     (o.net_cents - o.cost_cents - o.tax_cents) * (i.price_cents * i.quantity) * 1.0 / NULLIF((SELECT SUM(t.price_cents * t.quantity) FROM order_items t WHERE t.order_id = o.id), 0)
              FROM orders o JOIN order_items i ON i.order_id = o.id AND i.is_bump = 1
              WHERE ${main}
            ) GROUP BY bump ORDER BY orders DESC`,
      args: [...a, ...a],
    }),
  ])
  const t: DbRow = totals.rows[0] ?? {}
  const mainOrders = n(t.orders)
  const rows = bumps.rows.map((b) => ({ name: String(b.bump), orders: n(b.orders), takeRate: mainOrders ? n(b.orders) / mainOrders : 0, revenue: Math.round(n(b.revenue)), profit: Math.round(n(b.profit)) }))
  const bumpRevenue = rows.reduce((s, b) => s + b.revenue, 0)
  const bumpProfit = rows.reduce((s, b) => s + b.profit, 0)
  const total = n(t.revenue) + bumpRevenue
  return { mainOrders, mainRevenue: n(t.revenue), mainProfit: n(t.profit), bumps: rows, bumpRevenue, bumpProfit, bumpShare: total ? bumpRevenue / total : 0 }
}
