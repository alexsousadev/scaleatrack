import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { sendPush } from '@/lib/notifications/notifications'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Reenvia para este aparelho os avisos de venda de hoje (no fuso de cada operacao). */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { endpoint } = await req.json()
    if (!endpoint) return NextResponse.json({ error: 'Ative o push neste aparelho primeiro.' }, { status: 400 })
    await initDb()
    const r = await db.execute(`
      SELECT n.dedupe_key, n.title, n.body FROM notifications n JOIN dashboards d ON d.id = n.dashboard_id
      WHERE n.kind = 'sale'
        AND date(n.created_at, printf('%+d hours', COALESCE(d.tz_offset, -3))) = date('now', printf('%+d hours', COALESCE(d.tz_offset, -3)))
      ORDER BY n.created_at ASC LIMIT 60`)
    if (!r.rows.length) return NextResponse.json({ ok: true, count: 0 })
    let sent = 0
    for (const n of r.rows as any[]) {
      const out = await sendPush({ title: String(n.title), body: String(n.body), url: '/pedidos', tag: `replay-${n.dedupe_key}` }, String(endpoint))
      if (!out.sent) return NextResponse.json({ error: 'O aviso não saiu. Desative e ative o push de novo.' }, { status: 502 })
      sent++
      await new Promise((ok) => setTimeout(ok, 250))
    }
    return NextResponse.json({ ok: true, count: sent })
  } catch (e) {
    return errorResponse(e)
  }
}
