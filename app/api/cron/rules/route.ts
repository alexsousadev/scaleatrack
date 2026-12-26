import { NextRequest, NextResponse } from 'next/server'
import { requireCronSecret } from '@/lib/auth/cron-auth'
import { tickRules } from '@/lib/rules/rules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Chamado pelo agendador do GitHub com o CRON_SECRET, como as outras rotas de cron (fail-closed). */
export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req)
  if (denied) return denied
  await tickRules()
  return NextResponse.json({ ok: true })
}
