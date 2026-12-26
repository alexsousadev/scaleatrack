import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cadastra este aparelho para receber push. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { subscription: s } = await req.json()
    if (!/^https:\/\//.test(String(s?.endpoint || '')) || !s?.keys?.p256dh || !s?.keys?.auth) {
      return NextResponse.json({ error: 'Inscrição de push inválida.' }, { status: 400 })
    }
    await initDb()
    await db.execute({
      sql: 'INSERT INTO push_subscriptions (endpoint, subscription) VALUES (?, ?) ON CONFLICT (endpoint) DO UPDATE SET subscription = excluded.subscription',
      args: [s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } })],
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { endpoint } = await req.json()
    await initDb()
    await db.execute({ sql: 'DELETE FROM push_subscriptions WHERE endpoint = ?', args: [String(endpoint || '')] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
