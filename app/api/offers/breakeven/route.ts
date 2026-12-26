import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { findOffer } from '@/lib/offers/offer-config'
import { offerScope } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, currency } = await readContext(req)
    const offer = await findOffer(dashboardId, req.nextUrl.searchParams.get('id'))
    if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
    const scope = await offerScope(dashboardId, range, offer.name)
    const [config, orders, spend] = await Promise.all([
      db.execute({ sql: `SELECT fee_percent, tax_percent, unit_cost_cents FROM offers WHERE id = ?`, args: [offer.id] }),
      db.execute({
        sql: `SELECT SUM(status = 'paid' AND parent_id IS NULL) AS paid, SUM(status = 'paid') AS paid_all, SUM(CASE WHEN status = 'paid' THEN gross_cents ELSE 0 END) AS gross,
                     SUM(CASE WHEN status = 'paid' THEN net_cents ELSE 0 END) AS net,
                     SUM(status IN ('refunded', 'chargedback') AND parent_id IS NULL) AS refunded
              FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND id IN (SELECT value FROM json_each(?))`,
        args: [dashboardId, range.fromUtc, range.toUtc, JSON.stringify(scope.orderIds ?? [])],
      }),
      db.execute({
        sql: `SELECT COALESCE(SUM(spend_cents), 0) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ? AND campaign_id IN (SELECT value FROM json_each(?))`,
        args: [dashboardId, range.fromLocal, range.toLocal, JSON.stringify(scope.campaignIds ?? [])],
      }),
    ])
    const o: any = orders.rows[0] ?? {}, c: any = config.rows[0] ?? {}
    const paid = Number(o.paid || 0), refunded = Number(o.refunded || 0)
    return NextResponse.json({
      currency, paid, spend: Number((spend.rows[0] as any)?.spend || 0),
      ticket: paid ? Math.round(Number(o.gross || 0) / paid) : 0,
      net: paid ? Math.round(Number(o.net || 0) / paid) : 0,
      refundRate: paid + refunded ? refunded / (paid + refunded) : 0,
      feePercent: c.fee_percent ?? null, taxPercent: c.tax_percent ?? null, unitCostCents: c.unit_cost_cents ?? null,
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    await initDb()
    const b = await req.json()
    const offer = await findOffer(String(b.dashboardId || ''), String(b.id || ''))
    if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
    const pct = (v: unknown) => (v === null || v === '' || v === undefined ? null : Math.min(100, Math.max(0, Number(v))))
    const fee = pct(b.feePercent), tax = pct(b.taxPercent)
    const cost = b.unitCostCents === null || b.unitCostCents === '' || b.unitCostCents === undefined ? null : Math.max(0, Math.round(Number(b.unitCostCents)))
    if ([fee, tax, cost].some((v) => v !== null && !Number.isFinite(v))) return NextResponse.json({ error: 'Valor inválido.' }, { status: 400 })
    await db.execute({ sql: `UPDATE offers SET fee_percent = ?, tax_percent = ?, unit_cost_cents = ? WHERE id = ?`, args: [fee, tax, cost, offer.id] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
