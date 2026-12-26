import { NextResponse } from 'next/server'
import { getCreatives } from '@/lib/creatives/creatives'
import { getOffers } from '@/lib/offers/offers'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, filters, currency, tzOffset } = await readContext(req)
  const [offers, creatives] = await Promise.all([
    getOffers(dashboardId, range),
    getCreatives(dashboardId, range, tzOffset, filters, req.nextUrl.searchParams.get('offer')),
  ])
  return NextResponse.json({ currency, offers: [...offers.positive, ...offers.negative].map((o) => o.name), ...creatives })
})
