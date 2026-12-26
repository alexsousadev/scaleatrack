import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { listWinners, migrateWinners } from '@/lib/launch/launch-migrate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Campanhas com lucro nos ultimos 7 dias. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    if (!dashboardId) return NextResponse.json({ error: 'Informe a operação.' }, { status: 400 })
    return NextResponse.json({ winners: await listWinners(dashboardId) })
  } catch (e) {
    return launchErrorResponse(e)
  }
}

/** Cria os rascunhos na conta reserva. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    if (!b?.dashboardId || !Array.isArray(b.campaignIds)) return NextResponse.json({ error: 'Informe a operação e as campanhas.' }, { status: 400 })
    const results = await migrateWinners({
      dashboardId: String(b.dashboardId), campaignIds: b.campaignIds.map(String), accountId: String(b.accountId || ''),
      pageId: String(b.pageId || ''), instagramId: b.instagramId ? String(b.instagramId) : '', pixelId: String(b.pixelId || ''),
    })
    return NextResponse.json({ results })
  } catch (e) {
    return launchErrorResponse(e)
  }
}
