import { NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { listStopLosses, saveStopLoss } from '@/lib/rules/rules'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const [items, accounts] = await Promise.all([
    listStopLosses(dashboardId),
    db.execute({ sql: `SELECT account_id, name FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1`, args: [dashboardId] }),
  ])
  return NextResponse.json({ items, accounts: (accounts.rows as any[]).map((a) => ({ id: String(a.account_id), name: String(a.name || a.account_id) })) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any() }) }, async ({ body }) => {
  const { dashboardId, ...input } = body
  const r = await saveStopLoss(String(dashboardId || ''), input)
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any(), id: z.any(), active: z.any() }) }, async ({ body }) => {
  const { dashboardId, id, active } = body
  if (typeof active !== 'boolean') return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
  await initDb()
  const r = await db.execute({ sql: `UPDATE stop_losses SET active = ? WHERE id = ? AND dashboard_id = ?`, args: [active ? 1 : 0, String(id), String(dashboardId)] })
  return r.rowsAffected ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Este stop-loss não existe mais.' }, { status: 404 })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any(), id: z.any() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  await initDb()
  await db.execute({ sql: `DELETE FROM stop_losses WHERE id = ? AND dashboard_id = ?`, args: [String(id), String(dashboardId)] })
  return NextResponse.json({ ok: true })
})
