import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { errorResponse, readContext } from '@/lib/request'
import { getPixelQuality, failedRecoverable } from '@/lib/tracking/pixel-quality'
import { getPageMetrics } from '@/lib/tracking/page-metrics'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range } = await readContext(req)
    const [quality, page, failed] = await Promise.all([
      getPixelQuality(dashboardId), getPageMetrics(dashboardId, range, req.nextUrl.searchParams.get('offer')), failedRecoverable(dashboardId),
    ])
    return NextResponse.json({ ...quality, page, failed })
  } catch (e) {
    return errorResponse(e)
  }
}
