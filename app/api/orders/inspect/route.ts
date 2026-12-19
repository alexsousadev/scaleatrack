import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { reprocessOrder } from '@/lib/order-reprocess'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    await initDb()
    const q = req.nextUrl.searchParams
    const r: any = (await db.execute({ sql: `SELECT raw FROM orders WHERE id = ? AND dashboard_id = ?`, args: [q.get('id') || '', q.get('dashboardId') || ''] })).rows[0]
    if (!r) return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 })
    let raw = String(r.raw ?? '')
    try { raw = JSON.stringify(JSON.parse(raw), null, 2) } catch {}
    return NextResponse.json({ raw })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id } = await req.json()
    const r = await reprocessOrder(String(dashboardId || ''), String(id || ''))
    return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
  } catch (e) {
    return errorResponse(e)
  }
}
