import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getCreatives } from '@/lib/creatives/creatives'
import { getOffers } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, filters, currency, tzOffset } = await readContext(req)
    const [offers, creatives] = await Promise.all([
      getOffers(dashboardId, range),
      getCreatives(dashboardId, range, tzOffset, filters, req.nextUrl.searchParams.get('offer')),
    ])
    return NextResponse.json({ currency, offers: [...offers.positive, ...offers.negative].map((o) => o.name), ...creatives })
  } catch (e) {
    return errorResponse(e)
  }
}
