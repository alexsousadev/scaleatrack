import { NextResponse } from 'next/server'
import { db, ensureDefaultDashboard, forgetDashboardExists, initDb, newId } from '@/lib/db'
import { forgetDashboardContext, bad } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const isColor = (v: unknown) => /^#[0-9a-f]{6}$/i.test(String(v))

export const GET = route({ auth: 'panel' }, async () => {
  await initDb()
  const list = () => db.execute(`SELECT * FROM dashboards ORDER BY is_default DESC, created_at`)
  let r = await list()
  if (!r.rows.length) { await ensureDefaultDashboard(); r = await list() }
  return NextResponse.json({ dashboards: r.rows })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ name: z.any(), color: z.any(), currency: z.any(), tzOffset: z.any(), viewType: z.any() }) }, async ({ body }) => {
  const { name, color, currency, tzOffset, viewType } = body
  const clean = String(name || '').trim().slice(0, 60)
  if (!clean) return bad('Dê um nome para a operação.')
  await initDb()
  const id = newId()
  await db.execute({
    sql: `INSERT INTO dashboards (id, name, color, currency, tz_offset, view_type) VALUES (?,?,?,?,?,?)`,
    args: [id, clean, isColor(color) ? color : null, currency || 'BRL', tzOffset ?? -3, viewType || 'Normal'],
  })
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ id: z.any(), name: z.any(), color: z.any(), isDefault: z.any() }) }, async ({ body }) => {
  const { id, name, color, isDefault } = body
  await initDb()
  if (name !== undefined) {
    const clean = String(name).trim().slice(0, 60)
    if (!clean) return bad('Dê um nome para a operação.')
    await db.execute({ sql: `UPDATE dashboards SET name = ? WHERE id = ?`, args: [clean, id] })
  }
  if (isColor(color)) await db.execute({ sql: `UPDATE dashboards SET color = ? WHERE id = ?`, args: [color, id] })
  if (isDefault) await db.execute({ sql: `UPDATE dashboards SET is_default = (id = ?)`, args: [id] })
  return NextResponse.json({ ok: true })
})

/** So exclui operacao sem vendas: apagar historico de faturamento nao tem volta. */
export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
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
})
