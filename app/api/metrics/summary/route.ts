import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSummary } from '@/lib/metrics'
import { getOffers, liveAccounts } from '@/lib/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const { dashboardId, range, filters, currency } = await readContext(req)
    const [summary, offers, live, quiet] = await Promise.all([getSummary(dashboardId, range, filters), getOffers(dashboardId, range, filters), liveAccounts(dashboardId),
      // Hotmart conectada que nunca mandou um pendente: o evento esta desmarcado la.
      db.execute({ sql: `SELECT 1 FROM webhooks w WHERE w.dashboard_id = ?1 AND w.enabled = 1 AND w.platform = 'hotmart'
                         AND NOT EXISTS (SELECT 1 FROM webhook_log l WHERE l.dashboard_id = ?1 AND l.platform = 'hotmart' AND l.result = 'waiting_payment') LIMIT 1`, args: [dashboardId] })])
    return NextResponse.json({ currency, ...summary, offers, liveAccounts: live, noPending: quiet.rows.length > 0 })
  } catch (e) {
    return errorResponse(e)
  }
}
