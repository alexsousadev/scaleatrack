import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { assertSafePublicUrl } from '@/lib/outbound'
import { deleteSubscription, saveSubscription } from '@/lib/repo/notifications'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cadastra este aparelho para receber push. */
export const POST = route({ auth: 'panel', body: z.looseObject({ subscription: z.any().optional() }) }, async ({ body }) => {
  const { subscription: s } = body
  if (!s?.keys?.p256dh || !s?.keys?.auth) {
    return NextResponse.json({ error: 'Inscrição de push inválida.' }, { status: 400 })
  }
  let endpoint: string
  try { endpoint = await assertSafePublicUrl(String(s?.endpoint || '')) }
  catch { return NextResponse.json({ error: 'Inscrição de push inválida.' }, { status: 400 }) }
  await initDb()
  await saveSubscription(endpoint, JSON.stringify({ endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }))
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ endpoint: z.any().optional() }) }, async ({ body }) => {
  const { endpoint } = body
  await initDb()
  await deleteSubscription(String(endpoint || ''))
  return NextResponse.json({ ok: true })
})
