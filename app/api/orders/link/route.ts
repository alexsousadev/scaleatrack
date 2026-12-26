import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { linkableCampaignsForOrder, orderMainProduct } from '@/lib/repo/orders'
import { offerResolver } from '@/lib/offers/offers'
import { linkSale, linkSaleToOrganic, unlinkSale } from '@/lib/orders/sale-link'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas para escolher: primeiro as da mesma oferta, depois as que gastaram no dia da venda. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const dashboardId = q.get('dashboardId') || '', orderId = q.get('orderId') || ''
  await initDb()
  const [order, campaigns, resolver] = await Promise.all([
    orderMainProduct(dashboardId, orderId),
    linkableCampaignsForOrder(dashboardId, orderId),
    offerResolver(dashboardId),
  ])
  if (!order) return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 })
  const offer = resolver.ofOrder(order.product, null)
  const rows = campaigns.map((c) => {
    const own = resolver.ofCampaign(String(c.id)) ?? null
    return { id: String(c.id), name: c.name || String(c.id), account: c.account || '', active: c.status === 'ACTIVE', spend: Number(c.spend), offer: own, same: own === offer }
  })
  rows.sort((a, b) => Number(b.same) - Number(a.same) || b.spend - a.spend || Number(b.active) - Number(a.active) || b.id.localeCompare(a.id))
  return NextResponse.json({ campaigns: rows })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ adId: z.any().optional(), adsetId: z.any().optional(), campaignId: z.any().optional(), dashboardId: z.any().optional(), orderId: z.any().optional(), organicLinkId: z.any().optional(), undo: z.any().optional() }) }, async ({ body }) => {
  const b = body
  await initDb()
  const id = String(b.orderId || ''), dashboardId = String(b.dashboardId || '')
  const error = b.undo ? await unlinkSale(dashboardId, id) : b.organicLinkId ? await linkSaleToOrganic(dashboardId, id, String(b.organicLinkId)) : await linkSale(dashboardId, id, { campaignId: String(b.campaignId || ''), adsetId: b.adsetId ? String(b.adsetId) : null, adId: b.adId ? String(b.adId) : null })
  return error ? NextResponse.json({ error }, { status: 400 }) : NextResponse.json({ ok: true })
})
