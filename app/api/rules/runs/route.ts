import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PAGE = 50

/** Historico das regras: o que cada uma fez e em qual conta, campanha e conjunto. `id`: so de uma regra; `before`: pagina seguinte. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const dashboardId = q.get('dashboardId') || ''
    const before = Number(q.get('before')) || 0
    await initDb()
    const where = ['h.dashboard_id = ?'], args: any[] = [dashboardId]
    if (q.get('id')) { where.push('h.rule_id = ?'); args.push(q.get('id')) }
    if (q.get('result')) { where.push('h.result = ?'); args.push(q.get('result')) }
    if (before) { where.push('h.id < ?'); args.push(before) }
    const [r, resolver] = await Promise.all([db.execute({
      sql: `SELECT h.id, h.object_id, h.object_name, h.action, h.result, h.detail, h.created_at,
                   COALESCE(r.name, h.rule_name) AS rule_name, r.id IS NULL AS rule_removed,
                   o.level, COALESCE(a.name, o.account_id) AS account, s.name AS adset,
                   CASE WHEN o.level = 'campaign' THEN o.object_id ELSE o.campaign_id END AS campaign_id, c.name AS campaign
            FROM rule_runs h
            LEFT JOIN rules r ON r.id = h.rule_id
            LEFT JOIN ad_objects o ON o.dashboard_id = h.dashboard_id AND o.platform = 'meta' AND o.object_id = h.object_id AND o.level IN ('campaign', 'adset', 'ad')
            LEFT JOIN ad_objects c ON c.dashboard_id = h.dashboard_id AND c.platform = 'meta' AND c.level = 'campaign' AND c.object_id = o.campaign_id AND o.level <> 'campaign'
            LEFT JOIN ad_objects s ON s.dashboard_id = h.dashboard_id AND s.platform = 'meta' AND s.level = 'adset' AND s.object_id = o.adset_id AND o.level = 'ad'
            LEFT JOIN ad_accounts a ON a.dashboard_id = h.dashboard_id AND a.platform = 'meta' AND a.account_id = o.account_id
            WHERE ${where.join(' AND ')} ORDER BY h.id DESC LIMIT ${PAGE + 1}`,
      args,
    }), offerResolver(dashboardId)])
    return NextResponse.json({
      more: r.rows.length > PAGE,
      runs: (r.rows as any[]).slice(0, PAGE).map(({ campaign_id, ...h }) => ({ ...h, offer: resolver.ofCampaign(campaign_id) ?? null })),
    })
  } catch (e) {
    return errorResponse(e)
  }
}
