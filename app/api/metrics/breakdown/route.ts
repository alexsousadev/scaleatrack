import { NextResponse } from 'next/server'
import { ordersByCountry, ordersByMethod, paidByOrderCountry, refundRateByAd, spendByCountry } from '@/lib/repo/metrics'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Gasto, lucro e ROAS por pais; reembolso, chargeback e recusa por anuncio, pais e meio de pagamento. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, filters } = await readContext(req)
  const accounts = filters.adAccountIds ?? []
  const [spend, sold, byAd, byCountry, byMethod] = await Promise.all([
    spendByCountry(dashboardId, range.fromLocal, range.toLocal, accounts),
    paidByOrderCountry(dashboardId, range.fromUtc, range.toUtc, accounts),
    refundRateByAd(dashboardId, range.fromUtc, range.toUtc, accounts),
    ordersByCountry(dashboardId, range.fromUtc, range.toUtc, accounts),
    ordersByMethod(dashboardId, range.fromUtc, range.toUtc, accounts),
  ])
  const spendBy = new Map(spend.map((r) => [String(r.country).toUpperCase(), Number(r.spend)]))
  const soldBy = new Map(sold.map((r) => [String(r.country), r]))
  const codes = new Set([...spendBy.keys(), ...soldBy.keys()])
  const countries = [...codes].map((code) => {
    const s = soldBy.get(code)
    const spendCents = spendBy.get(code) ?? 0, revenue = Number(s?.revenue ?? 0)
    return { country: code, spend: spendCents, revenue, sales: Number(s?.sales ?? 0), profit: revenue - Number(s?.cost ?? 0) - spendCents, roas: spendCents > 0 ? revenue / spendCents : null }
  }).filter((c) => c.country && (c.spend > 0 || c.sales > 0)).sort((a, b) => b.spend - a.spend || b.revenue - a.revenue)
  return NextResponse.json({
    countries, hasSpend: spendBy.size > 0,
    ads: byAd.map((r) => ({ id: String(r.ad_id), name: String(r.name), sales: Number(r.sales), refunded: Number(r.refunded), chargedback: Number(r.chargedback) })),
    byCountry, byMethod,
  })
})
