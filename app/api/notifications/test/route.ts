import { NextRequest, NextResponse } from 'next/server'
import { sendPush } from '@/lib/notifications'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Push de teste, so para o aparelho que pediu. */
export async function POST(req: NextRequest) {
  try {
    const { endpoint } = await req.json()
    if (!endpoint) return NextResponse.json({ error: 'Ative o push neste aparelho primeiro.' }, { status: 400 })
    const r = await sendPush({ title: 'Venda realizada! R$ 97,00', body: 'Este é um aviso de teste', url: '/configuracoes', tag: 'teste' }, String(endpoint))
    if (!r.sent) return NextResponse.json({ error: 'O aviso não saiu. Desative e ative o push de novo.' }, { status: 502 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
