import { NextResponse } from 'next/server'
import { tickRules } from '@/lib/rules/rules'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Chamado pelo agendador do GitHub com o CRON_SECRET, como as outras rotas de cron (fail-closed). */
export const GET = route({ auth: 'cron' }, async () => {
  await tickRules()
  return NextResponse.json({ ok: true })
})
