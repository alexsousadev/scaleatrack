import { NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cadastra este aparelho para receber push. */
export const POST = route({ auth: 'panel', body: z.looseObject({ subscription: z.any() }) }, async ({ body }) => {
  const { subscription: s } = body
  if (!/^https:\/\//.test(String(s?.endpoint || '')) || !s?.keys?.p256dh || !s?.keys?.auth) {
    return NextResponse.json({ error: 'Inscrição de push inválida.' }, { status: 400 })
  }
  await initDb()
  await db.execute({
    sql: 'INSERT INTO push_subscriptions (endpoint, subscription) VALUES (?, ?) ON CONFLICT (endpoint) DO UPDATE SET subscription = excluded.subscription',
    args: [s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } })],
  })
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ endpoint: z.any() }) }, async ({ body }) => {
  const { endpoint } = body
  await initDb()
  await db.execute({ sql: 'DELETE FROM push_subscriptions WHERE endpoint = ?', args: [String(endpoint || '')] })
  return NextResponse.json({ ok: true })
})
