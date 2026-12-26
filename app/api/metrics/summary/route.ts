import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getSummary } from '@/lib/metrics'
import { summaryExtras } from '@/lib/insights'
import { getOffers, liveAccounts } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, filters, currency, tzOffset } = await readContext(req)
    const [summary, offers, live] = await Promise.all([getSummary(dashboardId, range, filters), getOffers(dashboardId, range, filters), liveAccounts(dashboardId)])
    const extras = await summaryExtras(dashboardId, range, filters, tzOffset, summary)
    return NextResponse.json({ currency, tzOffset, ...summary, offers, liveAccounts: live, ...extras })
  } catch (e) {
    return errorResponse(e)
  }
}
