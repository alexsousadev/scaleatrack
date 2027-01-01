import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { deleteStopLoss, metaAccountNames, setStopLossActive } from '@/lib/repo/rules'
import { listStopLosses, saveStopLoss } from '@/lib/rules/rules'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const [items, accounts] = await Promise.all([
    listStopLosses(dashboardId),
    metaAccountNames(dashboardId),
  ])
  return NextResponse.json({ items, accounts: accounts.map((a) => ({ id: String(a.account_id), name: String(a.name || a.account_id) })) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, ...input } = body
  const r = await saveStopLoss(String(dashboardId || ''), input)
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), active: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, active } = body
  if (typeof active !== 'boolean') return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
  await initDb()
  return (await setStopLossActive(String(dashboardId), String(id), active)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Este stop-loss não existe mais.' }, { status: 404 })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  await initDb()
  await deleteStopLoss(String(dashboardId), String(id))
  return NextResponse.json({ ok: true })
})
