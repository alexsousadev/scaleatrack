import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { launchErrorResponse, setAdStatus } from '@/lib/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Liga ou desliga na Meta uma campanha, um conjunto ou um anuncio. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, on } = await req.json()
    if (typeof on !== 'boolean') return NextResponse.json({ error: 'Status inválido.' }, { status: 400 })
    const done = await setAdStatus(String(dashboardId || ''), String(id || ''), on)
    // A pessoa decidiu na mao: nenhuma regra reativa este item pelo que pausou antes.
    await db.execute({ sql: `UPDATE rule_runs SET released = 1 WHERE dashboard_id = ? AND object_id = ?`, args: [String(dashboardId), String(id)] })
    return NextResponse.json(done)
  } catch (e) {
    return launchErrorResponse(e)
  }
}
