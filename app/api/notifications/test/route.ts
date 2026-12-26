import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { sendPush } from '@/lib/notifications/notifications'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Push de teste, so para o aparelho que pediu. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { endpoint } = await req.json()
    if (!endpoint) return NextResponse.json({ error: 'Ative o push neste aparelho primeiro.' }, { status: 400 })
    const r = await sendPush({ title: '💰 Venda', body: 'Aviso de teste — R$ 97,00', url: '/configuracoes', tag: 'teste' }, String(endpoint))
    if (!r.sent) return NextResponse.json({ error: 'O aviso não saiu. Desative e ative o push de novo.' }, { status: 502 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
