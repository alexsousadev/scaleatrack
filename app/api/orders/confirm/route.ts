import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { confirmOrderPaid } from '@/lib/repo/orders'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Venda pendente que foi paga mas o gateway nao avisou: passa a contar em faturamento, lucro e ROAS. */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), orderId: z.any().optional() }) }, async ({ body }) => {
  await initDb()
  if (!(await confirmOrderPaid(String(body.dashboardId || ''), String(body.orderId || '')))) {
    return NextResponse.json({ error: 'Venda pendente não encontrada.' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
})
