import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { activeBudgets, getBudgetCap, saveBudgetCap } from '@/lib/rules/budget-cap'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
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
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, cap } = await req.json()
    return NextResponse.json({ cap: await saveBudgetCap(String(dashboardId || ''), cap) })
  } catch (e) {
    return errorResponse(e)
  }
}
