import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { listOffers, withMerged } from '@/lib/offers/offer-config'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Nomes de ofertas, produtos e paginas que o olho do cabecalho borra. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [offers, products] = await Promise.all([
      listOffers(dashboardId),
      db.execute({ sql: `SELECT DISTINCT product_name AS name FROM order_items WHERE dashboard_id = ? AND product_name <> ''`, args: [dashboardId] }),
    ])
    const names = offers.flatMap((o) => withMerged(o).flatMap((m) => [m.name, ...m.products, m.pageUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')]))
    return NextResponse.json({ names: [...new Set([...names, ...(products.rows as any[]).map((p) => String(p.name))])].filter(Boolean) })
  } catch (e) {
    return errorResponse(e)
  }
}
