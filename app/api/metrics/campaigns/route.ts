import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getAdObjects, getSummary } from '@/lib/metrics'
import { getOffers, offerScope } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Ofertas com movimento e o resumo da escolhida (ou de todas). */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, currency, tzOffset } = await readContext(req)
    const offer = req.nextUrl.searchParams.get('offer')
    const scope = offer ? await offerScope(dashboardId, range, offer) : {}
    const orderSql = scope.orderIds ? ` AND o.id IN (SELECT value FROM json_each(?))` : ''
    const orderArgs = [dashboardId, range.fromUtc, range.toUtc, ...(scope.orderIds ? [JSON.stringify(scope.orderIds)] : [])]
    const campaignSql = scope.campaignIds ? ` AND campaign_id IN (SELECT value FROM json_each(?))` : ''
    const campaignArgs = [dashboardId, range.fromLocal, range.toLocal, ...(scope.campaignIds ? [JSON.stringify(scope.campaignIds)] : [])]
    const product = `(SELECT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product`
    const orders = (where: string, columns: string, tail: string) =>
      db.execute({ sql: `SELECT ${columns} FROM orders o WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?${orderSql} AND ${where} ${tail}`, args: orderArgs })

    const [offers, s, hourly, countries, open, refusedRows, noAd, ads] = await Promise.all([
      getOffers(dashboardId, range),
      getSummary(dashboardId, range, scope),
      db.execute({ sql: `SELECT hour, SUM(spend_cents) AS spend FROM ad_hourly WHERE dashboard_id = ? AND date BETWEEN ? AND ?${campaignSql} GROUP BY hour`, args: campaignArgs }),
      orders(`o.status = 'paid'`, `UPPER(COALESCE(o.customer_country, '')) AS country, SUM(o.parent_id IS NULL) AS sales, SUM(o.net_cents) AS revenue`, `GROUP BY 1 ORDER BY sales DESC, revenue DESC`),
      orders(`o.status = 'waiting_payment'`, `o.id, o.net_cents AS value, o.created_at, o.payment_method AS method, o.customer_name AS customer, ${product}`, `ORDER BY o.created_at DESC LIMIT 20`),
      orders(`o.status = 'refused' AND o.parent_id IS NULL`, `o.id, o.net_cents AS value, o.original_currency, o.original_net_cents, o.created_at, o.payment_method AS method, o.customer_name AS customer, COALESCE(NULLIF(o.integration_name, ''), o.platform) AS source, ${product}, (SELECT name FROM ad_objects a WHERE a.dashboard_id = o.dashboard_id AND a.level = 'campaign' AND a.object_id = o.campaign_id LIMIT 1) AS campaign_name, (SELECT name FROM ad_objects a WHERE a.dashboard_id = o.dashboard_id AND a.level = 'ad' AND a.object_id = o.ad_id LIMIT 1) AS ad_name`, `ORDER BY o.created_at DESC LIMIT 30`),
      orders(`o.status IN ('paid', 'waiting_payment') AND o.ad_id IS NULL AND o.manual_link IS NULL`, `o.id, o.status = 'waiting_payment' AS pending, o.net_cents AS value, o.created_at, COALESCE(o.integration_name, o.platform) AS source, ${product}`, `ORDER BY o.created_at DESC LIMIT 50`),
      getAdObjects(dashboardId, 'ad', range, scope),
    ])
    const spendByHour = new Map((hourly.rows as any[]).map((r) => [Number(r.hour), Number(r.spend)]))
    const salesByHour = new Map((s.byHour as any[]).map((r) => [Number(r.hour), r]))
    const hours = Array.from({ length: 24 }, (_, hour) => {
      const o = salesByHour.get(hour)
      const revenue = Number(o?.revenue ?? 0)
      const spend = spendByHour.get(hour) ?? 0
      const cost = Number(o?.cost ?? 0)
      return {
        hour,
        sales: Number(o?.sales ?? 0),
        pending: Number(o?.pending ?? 0),
        refused: Number(o?.refused ?? 0),
        revenue,
        spend,
        cost,
        profit: revenue - spend - cost,
      }
    })
    const losing = ads.filter((a) => a.status === 'ACTIVE' && a.spend > 0 && a.profit < 0).sort((a, b) => a.profit - b.profit)

    return NextResponse.json({
      currency, tzOffset,
      offers: [...offers.positive, ...offers.negative],
      summary: {
        revenue: s.revenue, spend: s.spend, profit: s.profit, roas: s.roas, margin: s.margin, costs: s.cost + s.tax + s.otherExpenses,
        pending: s.pendingRevenue, pendingCount: s.ordersCount.pending, refusedCount: s.ordersCount.refused, refusedRevenue: s.refusedRevenue, refunded: s.refundedRevenue, averageTicket: s.averageTicket, cpa: s.cpa,
        initiated: s.ordersCount.total, approved: s.ordersCount.approved, funnel: s.metaFunnel,
        products: s.byProduct, methods: s.approvalByMethod, sources: s.bySource, placements: s.byPlacement,
      },
      hours,
      hourlySpend: [...spendByHour.values()].reduce((a, b) => a + b, 0),
      countries: countries.rows, open: open.rows, refused: refusedRows.rows, noAd: noAd.rows,
      losing: { total: losing.reduce((sum, a) => sum + a.profit, 0), ads: losing.slice(0, 20).map((a) => ({ id: a.id, name: a.name, accountName: a.accountName || null, spend: a.spend, sales: a.approvedOrders, pending: a.pendingOrders, refused: a.refusedOrders, profit: a.profit })), count: losing.length },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
