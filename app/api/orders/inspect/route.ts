import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { orderRaw } from '@/lib/repo/orders'
import { reprocessOrder } from '@/lib/orders/order-reprocess'
import { redactRawString } from '@/lib/orders/redact'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  await initDb()
  const q = req.nextUrl.searchParams
  const raw = await orderRaw(q.get('id') || '', q.get('dashboardId') || '')
  if (raw === undefined) return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 })
  return NextResponse.json({ raw: redactRawString(raw) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  const r = await reprocessOrder(String(dashboardId || ''), String(id || ''))
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})
