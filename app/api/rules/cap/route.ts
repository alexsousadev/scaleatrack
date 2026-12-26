import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { metaAccountsForCap } from '@/lib/repo/rules'
import { activeBudgets, getBudgetCap, saveBudgetCap } from '@/lib/rules/budget-cap'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [cap, now, accounts] = await Promise.all([
    getBudgetCap(dashboardId), activeBudgets(dashboardId),
    metaAccountsForCap(dashboardId),
  ])
  return NextResponse.json({
    cap, active: now.total, currency: now.currency,
    accounts: accounts.map((a) => ({ id: String(a.account_id), name: String(a.name || a.account_id), currency: String(a.currency || now.currency), active: now.byAccount[String(a.account_id)] ?? 0 })),
  })
})

export const PUT = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), cap: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, cap } = body
  return NextResponse.json({ cap: await saveBudgetCap(String(dashboardId || ''), cap) })
})
