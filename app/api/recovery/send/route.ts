import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { manualPlan, sendManual } from '@/lib/recovery/recovery'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** O que sairia agora para este pedido: a tela mostra antes de pedir a confirmacao. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const { order: _o, s: _s, ...plan } = await manualPlan(q.get('orderId') || '', req.nextUrl.origin, Number(q.get('step')) || undefined)
    return NextResponse.json(plan)
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => ({}))
    return NextResponse.json(await sendManual(String(body.orderId || ''), req.nextUrl.origin, Number(body.step), body.again === true))
  } catch (e: any) {
    if (e instanceof Error) return NextResponse.json({ error: e.message }, { status: 400 })
    return errorResponse(e)
  }
}
