import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getSummary } from '@/lib/metrics'
import { getOffers, liveAccounts } from '@/lib/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, filters, currency } = await readContext(req)
    const [summary, offers, live] = await Promise.all([getSummary(dashboardId, range, filters), getOffers(dashboardId, range, filters), liveAccounts(dashboardId)])
    return NextResponse.json({ currency, ...summary, offers, liveAccounts: live })
  } catch (e) {
    return errorResponse(e)
  }
}
