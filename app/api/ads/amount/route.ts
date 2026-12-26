import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { changeAmount, launchErrorResponse } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Muda na Meta o orcamento diario ou o lance de uma campanha ou conjunto. `value` em centavos da moeda da conta. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, kind, value } = await req.json()
    if (!dashboardId || !id) return NextResponse.json({ error: 'Informe a operação e o item.' }, { status: 400 })
    if (kind !== 'budget' && kind !== 'bid') return NextResponse.json({ error: 'Tipo inválido.' }, { status: 400 })
    const to = Number(value)
    if (!Number.isInteger(to) || to <= 0 || to > 1e10) return NextResponse.json({ error: 'Informe um valor maior que zero.' }, { status: 400 })
    const r = await changeAmount(String(dashboardId), String(id), kind, () => to, false, 'refuse', true)
    return NextResponse.json(r)
  } catch (e) {
    return launchErrorResponse(e)
  }
}
