import { NextResponse } from 'next/server'
import { tickRules } from '@/lib/rules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Chamado pelo agendador do GitHub. Sem senha de proposito: so confere regras ja vencidas, o mesmo que uma visita
 * na pagina faz, e a trava no banco limita a uma rodada a cada 45 s, venha de onde vier.
 */
export async function GET() {
  await tickRules()
  return NextResponse.json({ ok: true })
}
