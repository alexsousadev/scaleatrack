import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { listOffers, withMerged } from '@/lib/offers/offer-config'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 80)
    if (!dashboardId || q.length < 2) return NextResponse.json({ offers: [], campaigns: [], orders: [] })
    await initDb()
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
    const [offers, campaigns, orders] = await Promise.all([
      listOffers(dashboardId),
      db.execute({ sql: `SELECT object_id, name FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level = 'campaign' AND name LIKE ? ESCAPE '\\' ORDER BY (effective_status = 'ACTIVE') DESC LIMIT 6`, args: [dashboardId, like] }),
      db.execute({
        sql: `SELECT id, customer_name, customer_email, external_id, status FROM orders
              WHERE dashboard_id = ? AND (customer_name LIKE ? ESCAPE '\\' OR customer_email LIKE ? ESCAPE '\\' OR customer_phone LIKE ? ESCAPE '\\' OR external_id LIKE ? ESCAPE '\\')
              ORDER BY created_at DESC LIMIT 6`,
        args: [dashboardId, like, like, like, like],
      }),
    ])
    const key = fold(q)
    return NextResponse.json({
      offers: offers.filter((o) => withMerged(o).some((m) => fold(m.name).includes(key))).slice(0, 6).map((o) => ({ id: o.id, name: o.name })),
      campaigns: (campaigns.rows as any[]).map((c) => ({ id: String(c.object_id), name: String(c.name) })),
      orders: (orders.rows as any[]).map((o) => ({ id: String(o.id), name: String(o.customer_name || o.customer_email || o.external_id), email: o.customer_email ?? null, externalId: String(o.external_id), status: String(o.status) })),
    })
  } catch (e) {
    return errorResponse(e)
  }
}
