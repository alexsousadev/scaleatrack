import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DEFAULT_DAYS: Record<string, number> = { pix: 2, boleto: 3, credit_card: 30, paypal: 7 }

/** Prazo de repasse: regra da plataforma + meio de pagamento, depois da plataforma inteira ('*'), depois o padrao. */
function payoutDays(terms: Map<string, number>, platform: string, method: string) {
  return terms.get(`${platform}|${method}`) ?? terms.get(`${platform}|*`) ?? DEFAULT_DAYS[method] ?? 30
}

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, tzOffset, currency } = await readContext(req)
    const today = new Date(Date.now() + tzOffset * 3600 * 1000).toISOString().slice(0, 10)
    const since = new Date(Date.now() - 120 * 864e5).toISOString()
    const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 864e5).toISOString().slice(0, 10)
    const [termRows, orders, spend, platforms] = await Promise.all([
      db.execute({ sql: `SELECT platform, payment_method, days FROM payout_terms WHERE dashboard_id = ?`, args: [dashboardId] }),
      db.execute({
        sql: `SELECT platform, COALESCE(NULLIF(payment_method, ''), 'credit_card') AS method, net_cents, COALESCE(approved_at, created_at) AS approved_at
              FROM orders WHERE dashboard_id = ? AND status = 'paid' AND refunded_at IS NULL AND COALESCE(approved_at, created_at) >= ?`,
        args: [dashboardId, since],
      }),
      db.execute({ sql: `SELECT COALESCE(SUM(spend_cents), 0) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ?`, args: [dashboardId, weekAgo, today] }),
      db.execute({ sql: `SELECT DISTINCT platform FROM orders WHERE dashboard_id = ?`, args: [dashboardId] }),
    ])
    const terms = new Map((termRows.rows as any[]).map((r) => [`${r.platform}|${r.payment_method}`, Number(r.days)]))
    const horizons = [7, 15, 30]
    const released = horizons.map(() => 0)
    const now = Date.now()
    for (const o of orders.rows as any[]) {
      const at = Date.parse(String(o.approved_at).includes('T') ? String(o.approved_at) : `${String(o.approved_at).replace(' ', 'T')}Z`)
      if (!Number.isFinite(at)) continue
      const due = at + payoutDays(terms, String(o.platform), String(o.method)) * 864e5
      if (due <= now) continue
      const inDays = (due - now) / 864e5
      horizons.forEach((h, i) => { if (inDays <= h) released[i] += Number(o.net_cents) })
    }
    return NextResponse.json({
      currency, horizons, released, dailySpend: Math.round(Number((spend.rows[0] as any).spend) / 7),
      platforms: (platforms.rows as any[]).map((r) => String(r.platform)),
      terms: (termRows.rows as any[]).map((r) => ({ platform: String(r.platform), method: String(r.payment_method), days: Number(r.days) })),
      defaults: DEFAULT_DAYS,
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    await initDb()
    const platform = String(b.platform || '').trim().toLowerCase().slice(0, 40)
    const method = String(b.method || '*').trim().toLowerCase().slice(0, 40) || '*'
    const days = Math.round(Number(b.days))
    if (!b.dashboardId || !platform || !Number.isFinite(days) || days < 0 || days > 365) return NextResponse.json({ error: 'Valor inválido.' }, { status: 400 })
    await db.execute({
      sql: `INSERT INTO payout_terms (dashboard_id, platform, payment_method, days) VALUES (?,?,?,?)
            ON CONFLICT (dashboard_id, platform, payment_method) DO UPDATE SET days = excluded.days`,
      args: [String(b.dashboardId), platform, method, days],
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    await initDb()
    await db.execute({ sql: `DELETE FROM payout_terms WHERE dashboard_id = ? AND platform = ? AND payment_method = ?`, args: [String(b.dashboardId), String(b.platform), String(b.method || '*')] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
