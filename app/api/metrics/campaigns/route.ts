import { NextResponse } from 'next/server'
import { hourlySpend, openOrders, paidByCountry, refusedOrders, unattributedOrders } from '@/lib/repo/metrics'
import { getAdObjects, getSummary } from '@/lib/metrics'
import { getOffers, offerScope } from '@/lib/offers/offers'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Ofertas com movimento e o resumo da escolhida (ou de todas). */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, currency, tzOffset } = await readContext(req)
  const offer = req.nextUrl.searchParams.get('offer')
  const scope = offer ? await offerScope(dashboardId, range, offer) : {}
  const [offers, s, hourly, countries, open, refusedRows, noAd, ads] = await Promise.all([
    getOffers(dashboardId, range),
    getSummary(dashboardId, range, scope),
    hourlySpend(dashboardId, range, scope),
    paidByCountry(dashboardId, range, scope),
    openOrders(dashboardId, range, scope),
    refusedOrders(dashboardId, range, scope),
    unattributedOrders(dashboardId, range, scope),
    getAdObjects(dashboardId, 'ad', range, scope),
  ])
  const spendByHour = new Map(hourly.map((r) => [Number(r.hour), Number(r.spend)]))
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
    countries, open, refused: refusedRows, noAd,
    losing: { total: losing.reduce((sum, a) => sum + a.profit, 0), ads: losing.slice(0, 20).map((a) => ({ id: a.id, name: a.name, accountName: a.accountName || null, spend: a.spend, sales: a.approvedOrders, pending: a.pendingOrders, refused: a.refusedOrders, profit: a.profit })), count: losing.length },
  })
})
