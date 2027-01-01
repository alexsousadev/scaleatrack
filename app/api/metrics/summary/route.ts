import { NextResponse } from 'next/server'
import { getSummary } from '@/lib/metrics'
import { summaryExtras } from '@/lib/insights'
import { getOffers, liveAccounts } from '@/lib/offers/offers'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, filters, currency, tzOffset } = await readContext(req)
  const [summary, offers, live] = await Promise.all([getSummary(dashboardId, range, filters), getOffers(dashboardId, range, filters), liveAccounts(dashboardId)])
  const extras = await summaryExtras(dashboardId, range, filters, tzOffset, summary)
  return NextResponse.json({ currency, tzOffset, ...summary, offers, liveAccounts: live, ...extras })
})
