import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getAdObjects } from '@/lib/metrics'
import { offerScope } from '@/lib/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, filters, currency } = await readContext(req)
    const level = (req.nextUrl.searchParams.get('level') || 'campaign') as 'account' | 'campaign' | 'adset' | 'ad'
    const parentId = req.nextUrl.searchParams.get('parentId')
    const offer = req.nextUrl.searchParams.get('offer')
    if (offer) Object.assign(filters, await offerScope(dashboardId, range, offer))
    return NextResponse.json({ currency, level, parentId, results: await getAdObjects(dashboardId, level, range, filters, parentId) })
  } catch (e) {
    return errorResponse(e)
  }
}
