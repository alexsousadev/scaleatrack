import { NextResponse } from 'next/server'
import { getGoal, saveGoal } from '@/lib/insights'
import { db, initDb } from '@/lib/db'
import { readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId } = await readContext(req)
  return { goal: await getGoal(dashboardId) }
})

export const PUT = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any() }) }, async ({ body }) => {
  await initDb()
  const d = await db.execute({ sql: `SELECT id FROM dashboards WHERE id = ?`, args: [String(body.dashboardId ?? '')] })
  if (!d.rows.length) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
  return { goal: await saveGoal(body.dashboardId, body) }
})
