import { NextRequest, NextResponse } from 'next/server'
import { panelGuard } from '@/lib/auth/panel-auth'
import { db, initDb } from '@/lib/db'
import { listHooks, saveHook, testHook } from '@/lib/outbound'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  return NextResponse.json({ hooks: await listHooks(req.nextUrl.searchParams.get('dashboardId') || '') })
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  const b = await req.json().catch(() => null)
  const dashboardId = String(b?.dashboardId || '')
  if (!dashboardId) return NextResponse.json({ error: 'Operação inválida.' }, { status: 400 })
  try {
    await initDb()
    if (b.action === 'test') { await testHook(dashboardId, String(b.id || '')); return NextResponse.json({ ok: true }) }
    if (b.action === 'toggle') {
      await db.execute({ sql: `UPDATE outbound_hooks SET active = ? WHERE dashboard_id = ? AND id = ?`, args: [b.active ? 1 : 0, dashboardId, String(b.id || '')] })
    } else if (b.action === 'delete') {
      await db.execute({ sql: `DELETE FROM outbound_hooks WHERE dashboard_id = ? AND id = ?`, args: [dashboardId, String(b.id || '')] })
    } else await saveHook(dashboardId, b)
    return NextResponse.json({ hooks: await listHooks(dashboardId) })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Erro inesperado.' }, { status: 400 })
  }
}
