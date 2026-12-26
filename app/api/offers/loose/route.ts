import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas que gastaram no periodo e nao pertencem a nenhuma oferta. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, currency } = await readContext(req)
    const [resolver, spend] = await Promise.all([
      offerResolver(dashboardId),
      db.execute({
        sql: `SELECT i.campaign_id AS id, SUM(i.spend_cents) AS spend,
                     (SELECT name FROM ad_objects o WHERE o.dashboard_id = i.dashboard_id AND o.object_id = i.campaign_id LIMIT 1) AS name,
                     (SELECT effective_status FROM ad_objects o WHERE o.dashboard_id = i.dashboard_id AND o.object_id = i.campaign_id LIMIT 1) AS status,
                     (SELECT name FROM ad_accounts a WHERE a.dashboard_id = i.dashboard_id AND a.account_id = i.account_id LIMIT 1) AS account
              FROM ad_insights i WHERE i.dashboard_id = ? AND i.date BETWEEN ? AND ? AND i.campaign_id IS NOT NULL
              GROUP BY i.campaign_id HAVING SUM(i.spend_cents) > 0 ORDER BY spend DESC`,
        args: [dashboardId, range.fromLocal, range.toLocal],
      }),
    ])
    return NextResponse.json({
      currency,
      campaigns: (spend.rows as any[]).filter((c) => !resolver.ofCampaign(String(c.id)))
        .map((c) => ({ id: String(c.id), name: c.name || String(c.id), account: c.account || '', active: c.status === 'ACTIVE', spend: Number(c.spend) })),
    })
  } catch (e) {
    return errorResponse(e)
  }
}
