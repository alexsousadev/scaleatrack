import { NextRequest, NextResponse } from 'next/server'
import { panelGuard } from '@/lib/auth/panel-auth'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { duplicateAdObject } from '@/lib/meta/duplicate-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    const mode = b.mode === 'tomorrow' ? 'tomorrow' : 'paused'
    const budget = b.budgetCents == null || b.budgetCents === '' ? null : Number(b.budgetCents)
    if (budget != null && (!Number.isFinite(budget) || budget <= 0 || budget > 1e10)) return NextResponse.json({ error: 'Orçamento inválido.' }, { status: 400 })
    return NextResponse.json(await duplicateAdObject({ dashboardId: String(b.dashboardId || ''), id: String(b.id || ''), budgetCents: budget, mode }))
  } catch (e) {
    return launchErrorResponse(e)
  }
}
