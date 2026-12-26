import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { errorResponse } from '@/lib/request'
import { cleanRule } from '@/lib/rules/rule-config'
import { evaluateRule } from '@/lib/rules/rules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** O que a regra faria com os dados de agora. Nao grava e nao fala com a Meta. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, offerId, config, id } = await req.json()
    const clean = cleanRule(config)
    if (typeof clean === 'string') return NextResponse.json({ error: clean }, { status: 400 })
    return NextResponse.json({ items: await evaluateRule(String(dashboardId || ''), String(offerId || ''), clean, String(id || ''), true) })
  } catch (e) {
    return errorResponse(e)
  }
}
