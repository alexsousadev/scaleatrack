import { NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { activeBudgets, getBudgetCap, saveBudgetCap } from '@/lib/rules/budget-cap'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [cap, now, accounts] = await Promise.all([
    getBudgetCap(dashboardId), activeBudgets(dashboardId),
    db.execute({ sql: `SELECT account_id, name, currency FROM ad_accounts WHERE dashboard_id = ? AND enabled = 1 AND platform = 'meta'`, args: [dashboardId] }),
  ])
  return NextResponse.json({
    cap, active: now.total, currency: now.currency,
    accounts: (accounts.rows as any[]).map((a) => ({ id: String(a.account_id), name: String(a.name || a.account_id), currency: String(a.currency || now.currency), active: now.byAccount[String(a.account_id)] ?? 0 })),
  })
})

export const PUT = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any(), cap: z.any() }) }, async ({ body }) => {
  const { dashboardId, cap } = body
  return NextResponse.json({ cap: await saveBudgetCap(String(dashboardId || ''), cap) })
})
