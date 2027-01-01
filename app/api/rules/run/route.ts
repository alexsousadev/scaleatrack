import { NextResponse } from 'next/server'
import { runRuleNow } from '@/lib/rules/rules'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const r = await runRuleNow(String(body.dashboardId || ''), String(body.id || ''))
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})
