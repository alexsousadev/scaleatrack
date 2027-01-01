import { NextResponse } from 'next/server'
import { getGoal, saveGoal } from '@/lib/insights'
import { initDb } from '@/lib/db'
import { dashboardRowExists } from '@/lib/repo/dashboards'
import { readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId } = await readContext(req)
  return { goal: await getGoal(dashboardId) }
})

export const PUT = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }) }, async ({ body }) => {
  await initDb()
  if (!(await dashboardRowExists(String(body.dashboardId ?? '')))) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
  return { goal: await saveGoal(body.dashboardId, body) }
})
