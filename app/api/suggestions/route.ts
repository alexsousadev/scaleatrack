import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { decideSuggestion, listSuggestions } from '@/lib/ai-suggestions'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  return NextResponse.json({ suggestions: await listSuggestions(req.nextUrl.searchParams.get('dashboardId') || '') })
})

/** Aprova (executa na Meta pelas funcoes do painel) ou rejeita uma sugestao. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, decision } = await req.json()
    if (decision !== 'approve' && decision !== 'reject') return NextResponse.json({ error: 'Decisão inválida.' }, { status: 400 })
    return NextResponse.json(await decideSuggestion(String(dashboardId || ''), String(id || ''), decision === 'approve'))
  } catch (e) {
    return launchErrorResponse(e)
  }
}
