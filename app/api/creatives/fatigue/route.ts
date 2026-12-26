import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getFatigue } from '@/lib/creatives/fatigue'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, tzOffset } = await readContext(req)
    return NextResponse.json({ fatigue: await getFatigue(dashboardId, tzOffset) })
  } catch (e) {
    return errorResponse(e)
  }
}
