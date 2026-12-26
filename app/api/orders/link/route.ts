import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { offerResolver } from '@/lib/offers/offers'
import { linkSale, unlinkSale } from '@/lib/orders/sale-link'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas para escolher: primeiro as da mesma oferta, depois as que gastaram no dia da venda. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const dashboardId = q.get('dashboardId') || '', orderId = q.get('orderId') || ''
    await initDb()
    const [order, campaigns, resolver] = await Promise.all([
      db.execute({
        sql: `SELECT (SELECT product_name FROM order_items i WHERE i.order_id = COALESCE(o.parent_id, o.id) ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product
              FROM orders o WHERE o.id = ? AND o.dashboard_id = ?`,
        args: [orderId, dashboardId],
      }),
      db.execute({
        sql: `SELECT c.object_id AS id, c.name, c.effective_status AS status, a.name AS account,
                     COALESCE((SELECT SUM(i.spend_cents) FROM ad_insights i WHERE i.dashboard_id = c.dashboard_id AND i.campaign_id = c.object_id
                       AND i.date = (SELECT date(datetime(o.created_at), d.tz_offset || ' hours') FROM orders o JOIN dashboards d ON d.id = o.dashboard_id WHERE o.id = ?)), 0) AS spend
              FROM ad_objects c LEFT JOIN ad_accounts a ON a.dashboard_id = c.dashboard_id AND a.account_id = c.account_id
              WHERE c.dashboard_id = ? AND c.level = 'campaign'`,
        args: [orderId, dashboardId],
      }),
      offerResolver(dashboardId),
    ])
    if (!order.rows.length) return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 })
    const offer = resolver.ofOrder((order.rows[0] as any).product, null)
    const rows = (campaigns.rows as any[]).map((c) => {
      const own = resolver.ofCampaign(String(c.id)) ?? null
      return { id: String(c.id), name: c.name || String(c.id), account: c.account || '', active: c.status === 'ACTIVE', spend: Number(c.spend), offer: own, same: own === offer }
    })
    rows.sort((a, b) => Number(b.same) - Number(a.same) || b.spend - a.spend || Number(b.active) - Number(a.active) || b.id.localeCompare(a.id))
    return NextResponse.json({ campaigns: rows })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    await initDb()
    const id = String(b.orderId || ''), dashboardId = String(b.dashboardId || '')
    const error = b.undo ? await unlinkSale(dashboardId, id) : await linkSale(dashboardId, id, { campaignId: String(b.campaignId || ''), adsetId: b.adsetId ? String(b.adsetId) : null, adId: b.adId ? String(b.adId) : null })
    return error ? NextResponse.json({ error }, { status: 400 }) : NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
