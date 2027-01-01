import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { todaysSaleNotifications } from '@/lib/repo/notifications'
import { sendPush } from '@/lib/notifications/notifications'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Reenvia para este aparelho os avisos de venda de hoje (no fuso de cada operacao). */
export const POST = route({ auth: 'panel', body: z.looseObject({ endpoint: z.any().optional() }) }, async ({ body }) => {
  const { endpoint } = body
  if (!endpoint) return NextResponse.json({ error: 'Ative o push neste aparelho primeiro.' }, { status: 400 })
  await initDb()
  const rows = await todaysSaleNotifications()
  if (!rows.length) return NextResponse.json({ ok: true, count: 0 })
  let sent = 0
  for (const n of rows) {
    const out = await sendPush({ title: String(n.title), body: String(n.body), url: '/pedidos', tag: `replay-${n.dedupe_key}` }, String(endpoint))
    if (!out.sent) return NextResponse.json({ error: 'O aviso não saiu. Desative e ative o push de novo.' }, { status: 502 })
    sent++
    await new Promise((ok) => setTimeout(ok, 250))
  }
  return NextResponse.json({ ok: true, count: sent })
})
