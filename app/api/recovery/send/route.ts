import { NextResponse } from 'next/server'
import { manualPlan, sendManual } from '@/lib/recovery/recovery'
import { errorResponse } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** O que sairia agora para este pedido: a tela mostra antes de pedir a confirmacao. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const { order: _o, s: _s, ...plan } = await manualPlan(q.get('orderId') || '', req.nextUrl.origin, Number(q.get('step')) || undefined)
  return NextResponse.json(plan)
})

const onSendError = (e: unknown) => e instanceof Error ? NextResponse.json({ error: e.message }, { status: 400 }) : errorResponse(e)

export const POST = route({ auth: 'panel', body: z.looseObject({ orderId: z.any().optional(), step: z.any().optional(), again: z.any().optional() }).optional(), onError: onSendError }, async ({ req, body: input }) => {
  const body: any = input ?? {}
  return NextResponse.json(await sendManual(String(body.orderId || ''), req.nextUrl.origin, Number(body.step), body.again === true))
})
