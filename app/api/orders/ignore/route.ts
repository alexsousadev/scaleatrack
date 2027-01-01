import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { setOrderIgnored } from '@/lib/repo/orders'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Venda de teste: status 'ignored' tira de faturamento, lucro, ROAS e regras (todas contam status explicito).
 * O status real fica em ignored_status, para desfazer. Order bumps vao junto.
 */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), orderId: z.any().optional(), ignore: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, orderId, ignore } = body
  await initDb()
  if (!(await setOrderIgnored(String(dashboardId || ''), String(orderId || ''), !!ignore))) return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 })
  return NextResponse.json({ ok: true })
})
