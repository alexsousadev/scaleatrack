import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { errorResponse } from '@/lib/request'
import { runRuleNow } from '@/lib/rules/rules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id } = await req.json()
    const r = await runRuleNow(String(dashboardId || ''), String(id || ''))
    return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
  } catch (e) {
    return errorResponse(e)
  }
}
