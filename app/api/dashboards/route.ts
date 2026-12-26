import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, ensureDefaultDashboard, forgetDashboardExists, initDb, newId } from '@/lib/db'
import { errorResponse, forgetDashboardContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const isColor = (v: unknown) => /^#[0-9a-f]{6}$/i.test(String(v))

export async function GET() {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    await initDb()
    const list = () => db.execute(`SELECT * FROM dashboards ORDER BY is_default DESC, created_at`)
    let r = await list()
    if (!r.rows.length) { await ensureDefaultDashboard(); r = await list() }
    return NextResponse.json({ dashboards: r.rows })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { name, color, currency, tzOffset, viewType } = await req.json()
    const clean = String(name || '').trim().slice(0, 60)
    if (!clean) return bad('Dê um nome para a operação.')
    await initDb()
    const id = newId()
    await db.execute({
      sql: `INSERT INTO dashboards (id, name, color, currency, tz_offset, view_type) VALUES (?,?,?,?,?,?)`,
      args: [id, clean, isColor(color) ? color : null, currency || 'BRL', tzOffset ?? -3, viewType || 'Normal'],
    })
    return NextResponse.json({ id })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { id, name, color, isDefault } = await req.json()
    await initDb()
    if (name !== undefined) {
      const clean = String(name).trim().slice(0, 60)
      if (!clean) return bad('Dê um nome para a operação.')
      await db.execute({ sql: `UPDATE dashboards SET name = ? WHERE id = ?`, args: [clean, id] })
    }
    if (isColor(color)) await db.execute({ sql: `UPDATE dashboards SET color = ? WHERE id = ?`, args: [color, id] })
    if (isDefault) await db.execute({ sql: `UPDATE dashboards SET is_default = (id = ?)`, args: [id] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

/** So exclui operacao sem vendas: apagar historico de faturamento nao tem volta. */
export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const id = req.nextUrl.searchParams.get('id') || ''
    await initDb()
    const r = await db.execute({
      sql: `SELECT (SELECT COUNT(*) FROM dashboards) AS total, (SELECT COUNT(*) FROM orders WHERE dashboard_id = ?) AS orders`,
      args: [id],
    })
    const row: any = r.rows[0]
    if (Number(row.total) <= 1) return bad('É preciso ter pelo menos uma operação.', 409)
    if (Number(row.orders) > 0) return bad(`Esta operação tem ${row.orders} pedido(s) e não pode ser excluída, para não perder o histórico.`, 409)
    // Toda tabela com dashboard_id: o que sobrasse ficaria orfao (tokens MCP, regras, rascunhos...).
    const tables = ['webhooks', 'api_tokens', 'ad_accounts', 'ad_objects', 'ad_insights', 'offers', 'offer_links', 'ad_hourly', 'ad_media', 'pixels', 'capi_queue', 'visits', 'events', 'expenses', 'product_costs', 'notifications',
      'rules', 'rule_runs', 'launches', 'mcp_tokens', 'mcp_codes', 'mcp_calls', 'webhook_log', 'recovery_emails', 'order_items']
    await db.batch([
      { sql: `DELETE FROM pixel_targets WHERE pixel_id IN (SELECT id FROM pixels WHERE dashboard_id = ?)`, args: [id] },
      ...tables.map((t) => ({ sql: `DELETE FROM ${t} WHERE dashboard_id = ?`, args: [id] })),
      { sql: `DELETE FROM dashboards WHERE id = ?`, args: [id] },
    ], 'write')
    forgetDashboardExists(id)
    forgetDashboardContext(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
