import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { createPixel, launchErrorResponse } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, accountId, name } = await req.json()
    return NextResponse.json(await createPixel(String(dashboardId || ''), String(accountId || ''), String(name || '')))
  } catch (e) {
    return launchErrorResponse(e)
  }
}
