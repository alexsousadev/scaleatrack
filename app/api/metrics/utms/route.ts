import { NextResponse } from 'next/server'
import { getByUtm } from '@/lib/metrics'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, filters, currency } = await readContext(req)
  const groupBy = req.nextUrl.searchParams.get('groupBy') || 'utmCampaign'
  return NextResponse.json({ currency, groupBy, results: await getByUtm(dashboardId, groupBy, range, filters) })
})
