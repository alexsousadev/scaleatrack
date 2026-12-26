import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas que uma regra pode escolher, com a oferta de cada uma. No ar primeiro. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [resolver, r] = await Promise.all([offerResolver(dashboardId), db.execute({
      sql: `SELECT o.object_id, o.name, o.effective_status = 'ACTIVE' AS active, a.name AS account FROM ad_objects o
            JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id AND a.enabled = 1
            WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'campaign' AND COALESCE(o.effective_status, '') NOT IN ('ARCHIVED', 'DELETED')
            ORDER BY active DESC, o.name`,
      args: [dashboardId],
    })])
    return NextResponse.json({ campaigns: (r.rows as any[]).map((c) => {
      const offer = resolver.ofCampaign(String(c.object_id))
      return { id: String(c.object_id), name: String(c.name), account: String(c.account ?? ''), active: Number(c.active) === 1, offerId: offer ? resolver.idOf(offer) : null }
    }) })
  } catch (e) {
    return errorResponse(e)
  }
}
