import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { errorResponse, readContext } from '@/lib/request'
import { getTracking } from '@/lib/tracking'
import { urlParamsTemplate } from '@/lib/utm'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range } = await readContext(req)
    return NextResponse.json({ ...(await getTracking(dashboardId, range)), urlTemplate: urlParamsTemplate('meta') })
  } catch (e) {
    return errorResponse(e)
  }
}
