import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { deletePayoutTerm, orderPlatforms, paidOrdersForPayout, payoutTerms, spendBetween, upsertPayoutTerm } from '@/lib/repo/finance'
import { readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DEFAULT_DAYS: Record<string, number> = { pix: 2, boleto: 3, credit_card: 30, paypal: 7 }

/** Prazo de repasse: regra da plataforma + meio de pagamento, depois da plataforma inteira ('*'), depois o padrao. */
function payoutDays(terms: Map<string, number>, platform: string, method: string) {
  return terms.get(`${platform}|${method}`) ?? terms.get(`${platform}|*`) ?? DEFAULT_DAYS[method] ?? 30
}

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, tzOffset, currency } = await readContext(req)
  const today = new Date(Date.now() + tzOffset * 3600 * 1000).toISOString().slice(0, 10)
  const since = new Date(Date.now() - 120 * 864e5).toISOString()
  const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 864e5).toISOString().slice(0, 10)
  const [termRows, orders, spend, platforms] = await Promise.all([
    payoutTerms(dashboardId),
    paidOrdersForPayout(dashboardId, since),
    spendBetween(dashboardId, weekAgo, today),
    orderPlatforms(dashboardId),
  ])
  const terms = new Map(termRows.map((r) => [`${r.platform}|${r.payment_method}`, Number(r.days)]))
  const horizons = [7, 15, 30]
  const released = horizons.map(() => 0)
  const now = Date.now()
  for (const o of orders) {
    const at = Date.parse(String(o.approved_at).includes('T') ? String(o.approved_at) : `${String(o.approved_at).replace(' ', 'T')}Z`)
    if (!Number.isFinite(at)) continue
    const due = at + payoutDays(terms, String(o.platform), String(o.method)) * 864e5
    if (due <= now) continue
    const inDays = (due - now) / 864e5
    horizons.forEach((h, i) => { if (inDays <= h) released[i] += Number(o.net_cents) })
  }
  return NextResponse.json({
    currency, horizons, released, dailySpend: Math.round(spend / 7),
    platforms: platforms,
    terms: termRows.map((r) => ({ platform: String(r.platform), method: String(r.payment_method), days: Number(r.days) })),
    defaults: DEFAULT_DAYS,
  })
})

export const PUT = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), days: z.any().optional(), method: z.any().optional(), platform: z.any().optional() }) }, async ({ body }) => {
  const b = body
  await initDb()
  const platform = String(b.platform || '').trim().toLowerCase().slice(0, 40)
  const method = String(b.method || '*').trim().toLowerCase().slice(0, 40) || '*'
  const days = Math.round(Number(b.days))
  if (!b.dashboardId || !platform || !Number.isFinite(days) || days < 0 || days > 365) return NextResponse.json({ error: 'Valor inválido.' }, { status: 400 })
  await upsertPayoutTerm(String(b.dashboardId), platform, method, days)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), method: z.any().optional(), platform: z.any().optional() }) }, async ({ body }) => {
  const b = body
  await initDb()
  await deletePayoutTerm(String(b.dashboardId), String(b.platform), String(b.method || '*'))
  return NextResponse.json({ ok: true })
})
