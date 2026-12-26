import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { getMcpLaunchPolicy, saveMcpLaunchPolicy } from '@/lib/mcp/mcp-launch'
import { resourceUrl } from '@/lib/mcp/mcp-oauth'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Endereco, conexoes ativas e atividade das IAs conectadas ao painel. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [connections, activity, launchPolicy] = await Promise.all([
      db.execute({ sql: `SELECT id, client_name AS name, created_at, last_used_at FROM mcp_tokens WHERE dashboard_id = ? ORDER BY created_at DESC`, args: [dashboardId] }),
      db.execute({ sql: `SELECT id, client_name AS name, tool, ok, ms, created_at FROM mcp_calls WHERE dashboard_id = ? ORDER BY created_at DESC LIMIT 50`, args: [dashboardId] }),
      getMcpLaunchPolicy(dashboardId),
    ])
    return NextResponse.json({ url: resourceUrl(req), connections: connections.rows, activity: activity.rows, launchPolicy })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Atualiza permissoes de subida de campanhas via MCP. */
export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json()
    const dashboardId = String(body?.dashboardId || '').trim()
    if (!dashboardId) return NextResponse.json({ error: 'Operação obrigatória.' }, { status: 400 })
    await initDb()
    const exists = await db.execute({ sql: `SELECT 1 FROM dashboards WHERE id = ?`, args: [dashboardId] })
    if (!exists.rows.length) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
    const launchPolicy = await saveMcpLaunchPolicy(dashboardId, { enabled: body?.enabled, allowActivate: body?.allowActivate })
    return NextResponse.json({ launchPolicy })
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
