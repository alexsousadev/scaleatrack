import { NextResponse } from 'next/server'
import { sendPush } from '@/lib/notifications/notifications'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Push de teste, so para o aparelho que pediu. */
export const POST = route({ auth: 'panel', body: z.looseObject({ endpoint: z.any().optional() }) }, async ({ body }) => {
  const { endpoint } = body
  if (!endpoint) return NextResponse.json({ error: 'Ative o push neste aparelho primeiro.' }, { status: 400 })
  const r = await sendPush({ title: '💰 Venda', body: 'Aviso de teste — R$ 97,00', url: '/configuracoes', tag: 'teste' }, String(endpoint))
  if (!r.sent) return NextResponse.json({ error: 'O aviso não saiu. Desative e ative o push de novo.' }, { status: 502 })
  return NextResponse.json({ ok: true })
})
