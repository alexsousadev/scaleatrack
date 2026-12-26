import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { liveNow } from '@/lib/live'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    return NextResponse.json(await liveNow(dashboardId))
  } catch (e) {
    return errorResponse(e)
  }
}
