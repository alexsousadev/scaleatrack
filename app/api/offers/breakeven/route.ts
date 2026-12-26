import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { campaignSpendTotal, offerEconomics, offerSalesTotals, setOfferEconomics } from '@/lib/repo/offers'
import { findOffer } from '@/lib/offers/offer-config'
import { offerScope } from '@/lib/offers/offers'
import type { OfferEconomics, OfferSalesTotals } from '@/lib/repo/offers'
import { readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, currency } = await readContext(req)
  const offer = await findOffer(dashboardId, req.nextUrl.searchParams.get('id'))
  if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
  const scope = await offerScope(dashboardId, range, offer.name)
  const [config, orders, spend] = await Promise.all([
    offerEconomics(offer.id),
    offerSalesTotals(dashboardId, range.fromUtc, range.toUtc, scope.orderIds ?? []),
    campaignSpendTotal(dashboardId, range.fromLocal, range.toLocal, scope.campaignIds ?? []),
  ])
  const o = orders ?? {} as Partial<OfferSalesTotals>, c = config ?? {} as Partial<OfferEconomics>
  const paid = Number(o.paid || 0), refunded = Number(o.refunded || 0)
  return NextResponse.json({
    currency, paid, spend,
    ticket: paid ? Math.round(Number(o.gross || 0) / paid) : 0,
    net: paid ? Math.round(Number(o.net || 0) / paid) : 0,
    refundRate: paid + refunded ? refunded / (paid + refunded) : 0,
    feePercent: c.fee_percent ?? null, taxPercent: c.tax_percent ?? null, unitCostCents: c.unit_cost_cents ?? null,
  })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), feePercent: z.any().optional(), id: z.any().optional(), taxPercent: z.any().optional(), unitCostCents: z.any().optional() }) }, async ({ body }) => {
  await initDb()
  const b = body
  const offer = await findOffer(String(b.dashboardId || ''), String(b.id || ''))
  if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
  const pct = (v: unknown) => (v === null || v === '' || v === undefined ? null : Math.min(100, Math.max(0, Number(v))))
  const fee = pct(b.feePercent), tax = pct(b.taxPercent)
  const cost = b.unitCostCents === null || b.unitCostCents === '' || b.unitCostCents === undefined ? null : Math.max(0, Math.round(Number(b.unitCostCents)))
  if ([fee, tax, cost].some((v) => v !== null && !Number.isFinite(v))) return NextResponse.json({ error: 'Valor inválido.' }, { status: 400 })
  await setOfferEconomics(offer.id, fee, tax, cost)
  return NextResponse.json({ ok: true })
})
