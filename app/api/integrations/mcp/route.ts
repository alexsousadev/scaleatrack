import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { resourceUrl } from '@/lib/mcp-oauth'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Endereco, conexoes ativas e atividade das IAs conectadas ao painel. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [connections, activity] = await Promise.all([
      db.execute({ sql: `SELECT id, client_name AS name, created_at, last_used_at FROM mcp_tokens WHERE dashboard_id = ? ORDER BY created_at DESC`, args: [dashboardId] }),
      db.execute({ sql: `SELECT id, client_name AS name, tool, ok, ms, created_at FROM mcp_calls WHERE dashboard_id = ? ORDER BY created_at DESC LIMIT 50`, args: [dashboardId] }),
    ])
    return NextResponse.json({ url: resourceUrl(req), connections: connections.rows, activity: activity.rows })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Desconecta uma IA: o token para de valer na hora. */
export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    await initDb()
    await db.execute({
      sql: `DELETE FROM mcp_tokens WHERE id = ? AND dashboard_id = ?`,
      args: [req.nextUrl.searchParams.get('id') || '', req.nextUrl.searchParams.get('dashboardId') || ''],
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
