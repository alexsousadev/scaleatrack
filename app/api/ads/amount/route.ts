import { NextResponse } from 'next/server'
import { changeAmount, launchErrorResponse } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Muda na Meta o orcamento diario ou o lance de uma campanha ou conjunto. `value` em centavos da moeda da conta. */
export const POST = route({ auth: 'panel', onError: launchErrorResponse, body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), kind: z.any().optional(), value: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, kind, value } = body
  if (!dashboardId || !id) return NextResponse.json({ error: 'Informe a operação e o item.' }, { status: 400 })
  if (kind !== 'budget' && kind !== 'bid') return NextResponse.json({ error: 'Tipo inválido.' }, { status: 400 })
  const to = Number(value)
  if (!Number.isInteger(to) || to <= 0 || to > 1e10) return NextResponse.json({ error: 'Informe um valor maior que zero.' }, { status: 400 })
  const r = await changeAmount(String(dashboardId), String(id), kind, () => to, false, 'refuse', true)
  return NextResponse.json(r)
})
