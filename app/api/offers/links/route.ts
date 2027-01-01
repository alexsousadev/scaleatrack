import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { applyOfferLinks, campaignChildren, linkableAccounts, linkableCampaigns, offerLinks } from '@/lib/repo/offers'
import { findOffer, listOffers, offerIds } from '@/lib/offers/offer-config'
import type { CampaignChildRow } from '@/lib/repo/offers'
import { offerResolver } from '@/lib/offers/offers'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas com a oferta de cada uma e de onde veio o vinculo. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const campaignId = req.nextUrl.searchParams.get('campaignId')
  if (campaignId) {
    const rows = await campaignChildren(dashboardId, campaignId)
    const item = (r: CampaignChildRow) => ({ id: String(r.id), name: r.name || String(r.id), status: r.status })
    return NextResponse.json({
      adsets: rows.filter((r) => r.level === 'adset').map((s) => ({ ...item(s), ads: rows.filter((a) => a.level === 'ad' && a.adset_id === s.id).map(item) })),
    })
  }
  const [resolver, accounts, campaigns, links, offers] = await Promise.all([
    offerResolver(dashboardId),
    linkableAccounts(dashboardId),
    linkableCampaigns(dashboardId),
    offerLinks(dashboardId),
    listOffers(dashboardId),
  ])
  const mainOf = new Map(offers.flatMap((o) => offerIds(o).map((id) => [id, o.id] as const)))
  const manual = new Map(links.map((l) => [String(l.object_id), mainOf.get(String(l.offer_id)) ?? null]))
  return NextResponse.json({
    accounts: accounts.map((a) => ({ ...a, linkedTo: manual.get(String(a.id)) ?? null })),
    campaigns: campaigns.map((c) => ({
      id: String(c.id), name: c.name, accountId: String(c.account_id), status: c.status,
      linkedTo: manual.get(String(c.id)) ?? null, offer: resolver.ofCampaign(String(c.id)) ?? null,
    })),
  })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), offerId: z.any().optional(), objectId: z.any().optional(), objectIds: z.any().optional(), level: z.any().optional(), on: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, offerId, objectId, objectIds, level, on } = body
  const ids = [...new Set((Array.isArray(objectIds) ? objectIds : [objectId]).filter(Boolean).map(String))].slice(0, 500)
  await initDb()
  if (!ids.length || !['account', 'campaign'].includes(level)) return NextResponse.json({ error: 'Vínculo inválido.' }, { status: 400 })
  const offer = await findOffer(String(dashboardId || ''), String(offerId || ''))
  if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
  await applyOfferLinks(dashboardId, ids, level, offer.id, on, offerIds(offer))
  return NextResponse.json({ ok: true })
})
