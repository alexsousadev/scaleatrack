import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { deleteSubscription, saveSubscription } from '@/lib/repo/notifications'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cadastra este aparelho para receber push. */
export const POST = route({ auth: 'panel', body: z.looseObject({ subscription: z.any().optional() }) }, async ({ body }) => {
  const { subscription: s } = body
  if (!/^https:\/\//.test(String(s?.endpoint || '')) || !s?.keys?.p256dh || !s?.keys?.auth) {
    return NextResponse.json({ error: 'Inscrição de push inválida.' }, { status: 400 })
  }
  await initDb()
  await saveSubscription(s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }))
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ endpoint: z.any().optional() }) }, async ({ body }) => {
  const { endpoint } = body
  await initDb()
  await deleteSubscription(String(endpoint || ''))
  return NextResponse.json({ ok: true })
})
