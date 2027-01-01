import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { searchCampaigns, searchOrders } from '@/lib/repo/search'
import { listOffers, withMerged } from '@/lib/offers/offer-config'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 80)
  if (!dashboardId || q.length < 2) return NextResponse.json({ offers: [], campaigns: [], orders: [] })
  await initDb()
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
  const [offers, campaigns, orders] = await Promise.all([
    listOffers(dashboardId),
    searchCampaigns(dashboardId, like),
    searchOrders(dashboardId, like),
  ])
  const key = fold(q)
  return NextResponse.json({
    offers: offers.filter((o) => withMerged(o).some((m) => fold(m.name).includes(key))).slice(0, 6).map((o) => ({ id: o.id, name: o.name })),
    campaigns: campaigns.map((c) => ({ id: String(c.object_id), name: String(c.name) })),
    orders: orders.map((o) => ({ id: String(o.id), name: String(o.customer_name || o.customer_email || o.external_id), email: o.customer_email ?? null, externalId: String(o.external_id), status: String(o.status) })),
  })
})
