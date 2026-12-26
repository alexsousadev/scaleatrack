import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { whatsappPlan } from '@/lib/recovery/recovery'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Link wa.me com a mensagem de recuperacao do pedido. O envio e manual, pela pessoa. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const plan = await whatsappPlan(q.get('dashboardId') || '', q.get('orderId') || '', req.nextUrl.origin)
    return NextResponse.json(plan, { status: 'error' in plan ? 422 : 200 })
  } catch (e) {
    return errorResponse(e)
  }
}
