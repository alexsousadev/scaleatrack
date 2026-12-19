import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { assistedSales } from '@/lib/audience'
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
    const [results, assisted] = await Promise.all([
      getAdObjects(dashboardId, level, range, filters, parentId),
      level === 'account' ? new Map<string, number>() : assistedSales(dashboardId, range, level),
    ])
    return NextResponse.json({ currency, level, parentId, results: results.map((r) => ({ ...r, assisted: assisted.get(r.id) ?? 0 })) })
  } catch (e) {
    return errorResponse(e)
  }
}
