import { after, NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { latestNotificationId, notificationsAfter } from '@/lib/repo/notifications'
import { sendDueSummaries } from '@/lib/notifications/notifications'
import { tickRules } from '@/lib/rules/rules'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Sem "after", devolve so a posicao atual: quem abre o painel nao recebe avisos antigos. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  await initDb()
  const cursor = req.nextUrl.searchParams.get('after')
  // Painel aberto tambem dispara o resumo, caso o cron nao rode.
  after(() => sendDueSummaries().catch((e) => console.warn('Resumo:', e?.message)))
  after(() => tickRules())
  if (cursor == null) {
    return NextResponse.json({ cursor: await latestNotificationId(), items: [] })
  }
  const rows = await notificationsAfter(Number(cursor) || 0)
  return NextResponse.json({ cursor: rows.length ? Number(rows[rows.length - 1].id) : Number(cursor) || 0, items: rows.filter((n) => !n.silent) })
})
