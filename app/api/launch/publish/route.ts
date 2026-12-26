import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { launchErrorResponse, publishLaunch } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, activate, checkOnly } = await req.json()
    return NextResponse.json(await publishLaunch(String(dashboardId || ''), String(id || ''), activate === true, checkOnly === true))
  } catch (e) {
    return launchErrorResponse(e)
  }
}
