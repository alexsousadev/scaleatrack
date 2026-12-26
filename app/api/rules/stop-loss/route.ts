import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { errorResponse } from '@/lib/request'
import { listStopLosses, saveStopLoss } from '@/lib/rules/rules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    const [items, accounts] = await Promise.all([
      listStopLosses(dashboardId),
      db.execute({ sql: `SELECT account_id, name FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1`, args: [dashboardId] }),
    ])
    return NextResponse.json({ items, accounts: (accounts.rows as any[]).map((a) => ({ id: String(a.account_id), name: String(a.name || a.account_id) })) })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, ...input } = await req.json()
    const r = await saveStopLoss(String(dashboardId || ''), input)
    return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, active } = await req.json()
    if (typeof active !== 'boolean') return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
    await initDb()
    const r = await db.execute({ sql: `UPDATE stop_losses SET active = ? WHERE id = ? AND dashboard_id = ?`, args: [active ? 1 : 0, String(id), String(dashboardId)] })
    return r.rowsAffected ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Este stop-loss não existe mais.' }, { status: 404 })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id } = await req.json()
    await initDb()
    await db.execute({ sql: `DELETE FROM stop_losses WHERE id = ? AND dashboard_id = ?`, args: [String(id), String(dashboardId)] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
