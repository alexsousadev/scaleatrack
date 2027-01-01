import { NextResponse } from 'next/server'
import { ensureDefaultDashboard, forgetDashboardExists, initDb, newId } from '@/lib/db'
import { dashboardDeletionFacts, deleteDashboardCascade, insertDashboard, listDashboards, renameDashboard, setDashboardColor, setDefaultDashboard } from '@/lib/repo/dashboards'
import { forgetDashboardContext, bad } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const isColor = (v: unknown) => /^#[0-9a-f]{6}$/i.test(String(v))

export const GET = route({ auth: 'panel' }, async () => {
  await initDb()
  let rows = await listDashboards()
  if (!rows.length) { await ensureDefaultDashboard(); rows = await listDashboards() }
  return NextResponse.json({ dashboards: rows })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ name: z.any().optional(), color: z.any().optional(), currency: z.any().optional(), tzOffset: z.any().optional(), viewType: z.any().optional() }) }, async ({ body }) => {
  const { name, color, currency, tzOffset, viewType } = body
  const clean = String(name || '').trim().slice(0, 60)
  if (!clean) return bad('Dê um nome para a operação.')
  await initDb()
  const id = newId()
  await insertDashboard(id, clean, isColor(color) ? color : null, currency || 'BRL', tzOffset ?? -3, viewType || 'Normal')
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ id: z.any().optional(), name: z.any().optional(), color: z.any().optional(), isDefault: z.any().optional() }) }, async ({ body }) => {
  const { id, name, color, isDefault } = body
  await initDb()
  if (name !== undefined) {
    const clean = String(name).trim().slice(0, 60)
    if (!clean) return bad('Dê um nome para a operação.')
    await renameDashboard(id, clean)
  }
  if (isColor(color)) await setDashboardColor(id, color)
  if (isDefault) await setDefaultDashboard(id)
  return NextResponse.json({ ok: true })
})

/** So exclui operacao sem vendas: apagar historico de faturamento nao tem volta. */
export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const id = req.nextUrl.searchParams.get('id') || ''
  await initDb()
  const row = await dashboardDeletionFacts(id)
  if (Number(row?.total) <= 1) return bad('É preciso ter pelo menos uma operação.', 409)
  if (Number(row?.orders) > 0) return bad(`Esta operação tem ${row?.orders} pedido(s) e não pode ser excluída, para não perder o histórico.`, 409)
  await deleteDashboardCascade(id)
  forgetDashboardExists(id)
  forgetDashboardContext(id)
  return NextResponse.json({ ok: true })
})
