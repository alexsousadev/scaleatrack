import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { heatmap } from '@/lib/insights'
import { offerScope } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Lucro por dia da semana e hora, no fuso da operação. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, filters } = await readContext(req)
    const offer = req.nextUrl.searchParams.get('offer')
    if (offer) Object.assign(filters, await offerScope(dashboardId, range, offer))
    return NextResponse.json({ cells: await heatmap(dashboardId, range, filters) })
  } catch (e) {
    return errorResponse(e)
  }
}
