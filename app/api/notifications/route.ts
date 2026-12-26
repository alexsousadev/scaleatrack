import { panelGuard } from '@/lib/auth/panel-auth'
import { after, NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { sendDueSummaries } from '@/lib/notifications/notifications'
import { tickRules } from '@/lib/rules/rules'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Sem "after", devolve so a posicao atual: quem abre o painel nao recebe avisos antigos. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    await initDb()
    const cursor = req.nextUrl.searchParams.get('after')
    // Painel aberto tambem dispara o resumo, caso o cron nao rode.
    after(() => sendDueSummaries().catch((e) => console.warn('Resumo:', e?.message)))
    after(() => tickRules())
    if (cursor == null) {
      const r = await db.execute('SELECT COALESCE(MAX(id), 0) AS id FROM notifications')
      return NextResponse.json({ cursor: Number((r.rows[0] as any).id), items: [] })
    }
    const r = await db.execute({
      sql: 'SELECT id, dashboard_id, kind, title, body, silent FROM notifications WHERE id > ? ORDER BY id LIMIT 50',
      args: [Number(cursor) || 0],
    })
    const rows = r.rows as any[]
    return NextResponse.json({ cursor: rows.length ? Number(rows[rows.length - 1].id) : Number(cursor) || 0, items: rows.filter((n) => !n.silent) })
  } catch (e) {
    return errorResponse(e)
  }
}
