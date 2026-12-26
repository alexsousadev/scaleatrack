import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Venda de teste: status 'ignored' tira de faturamento, lucro, ROAS e regras (todas contam status explicito).
 * O status real fica em ignored_status, para desfazer. Order bumps vao junto.
 */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, orderId, ignore } = await req.json()
    await initDb()
    const args = [String(dashboardId || ''), String(orderId || ''), String(orderId || '')]
    const r = ignore
      ? await db.execute({ sql: `UPDATE orders SET ignored_status = status, status = 'ignored', updated_at = datetime('now') WHERE dashboard_id = ? AND (id = ? OR parent_id = ?) AND status <> 'ignored'`, args })
      : await db.execute({ sql: `UPDATE orders SET status = COALESCE(ignored_status, 'paid'), ignored_status = NULL, updated_at = datetime('now') WHERE dashboard_id = ? AND (id = ? OR parent_id = ?) AND status = 'ignored'`, args })
    if (!r.rowsAffected) return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
