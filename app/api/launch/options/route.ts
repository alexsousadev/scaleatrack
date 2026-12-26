import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { launchErrorResponse, launchOptions } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    return NextResponse.json(await launchOptions(q.get('dashboardId') || '', q.get('accountId') || ''))
  } catch (e) {
    return launchErrorResponse(e)
  }
}
