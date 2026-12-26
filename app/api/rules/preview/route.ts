import { NextResponse } from 'next/server'
import { cleanRule } from '@/lib/rules/rule-config'
import { evaluateRule } from '@/lib/rules/rules'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** O que a regra faria com os dados de agora. Nao grava e nao fala com a Meta. */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), offerId: z.any().optional(), config: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, offerId, config, id } = body
  const clean = cleanRule(config)
  if (typeof clean === 'string') return NextResponse.json({ error: clean }, { status: 400 })
  return NextResponse.json({ items: await evaluateRule(String(dashboardId || ''), String(offerId || ''), clean, String(id || ''), true) })
})
