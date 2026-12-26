import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getGoal, saveGoal } from '@/lib/insights'
import { db, initDb } from '@/lib/db'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    return NextResponse.json({ goal: await getGoal(dashboardId) })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => null)
    await initDb()
    const d = await db.execute({ sql: `SELECT id FROM dashboards WHERE id = ?`, args: [String(body?.dashboardId ?? '')] })
    if (!d.rows.length) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
    return NextResponse.json({ goal: await saveGoal(body.dashboardId, body) })
  } catch (e) {
    return errorResponse(e)
  }
}
