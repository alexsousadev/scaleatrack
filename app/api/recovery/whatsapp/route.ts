import { NextResponse } from 'next/server'
import { whatsappPlan } from '@/lib/recovery/recovery'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Link wa.me com a mensagem de recuperacao do pedido. O envio e manual, pela pessoa. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const plan = await whatsappPlan(q.get('dashboardId') || '', q.get('orderId') || '', req.nextUrl.origin)
  return NextResponse.json(plan, { status: 'error' in plan ? 422 : 200 })
})
