import { NextResponse } from 'next/server'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { duplicateAdObject } from '@/lib/meta/duplicate-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const Body = z.looseObject({ mode: z.any().optional(), budgetCents: z.any().optional(), dashboardId: z.any().optional(), id: z.any().optional() })

export const POST = route({ auth: 'panel', body: Body, onError: launchErrorResponse }, async ({ body: b }) => {
  const mode = b.mode === 'tomorrow' ? 'tomorrow' : 'paused'
  const budget = b.budgetCents == null || b.budgetCents === '' ? null : Number(b.budgetCents)
  if (budget != null && (!Number.isFinite(budget) || budget <= 0 || budget > 1e10)) return NextResponse.json({ error: 'Orçamento inválido.' }, { status: 400 })
  return duplicateAdObject({ dashboardId: String(b.dashboardId || ''), id: String(b.id || ''), budgetCents: budget, mode })
})
