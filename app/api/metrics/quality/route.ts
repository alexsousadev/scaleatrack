import { NextResponse } from 'next/server'
import { readContext } from '@/lib/request'
import { getPixelQuality, failedRecoverable } from '@/lib/tracking/pixel-quality'
import { getPageMetrics } from '@/lib/tracking/page-metrics'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range } = await readContext(req)
  const [quality, page, failed] = await Promise.all([
    getPixelQuality(dashboardId), getPageMetrics(dashboardId, range, req.nextUrl.searchParams.get('offer')), failedRecoverable(dashboardId),
  ])
  return NextResponse.json({ ...quality, page, failed })
})
