import { NextResponse } from 'next/server'
import { decideSuggestion, listSuggestions } from '@/lib/ai-suggestions'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  return NextResponse.json({ suggestions: await listSuggestions(req.nextUrl.searchParams.get('dashboardId') || '') })
})

/** Aprova (executa na Meta pelas funcoes do painel) ou rejeita uma sugestao. */
export const POST = route({ auth: 'panel', onError: launchErrorResponse, body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), decision: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, decision } = body
  if (decision !== 'approve' && decision !== 'reject') return NextResponse.json({ error: 'Decisão inválida.' }, { status: 400 })
  return NextResponse.json(await decideSuggestion(String(dashboardId || ''), String(id || ''), decision === 'approve'))
})
