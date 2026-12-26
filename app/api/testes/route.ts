import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { creativeTests } from '@/lib/creatives/creative-tests'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Criativos das campanhas que subiram nos ultimos N dias, com metricas desde a subida e veredito. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, tzOffset, currency } = await readContext(req)
    const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get('dias')) || 7, 2), 30)
    return NextResponse.json({ currency, days, ...(await creativeTests(dashboardId, tzOffset, days)) })
  } catch (e) {
    return errorResponse(e)
  }
}
