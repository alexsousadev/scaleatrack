import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { ruleCampaigns } from '@/lib/repo/rules'
import { offerResolver } from '@/lib/offers/offers'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas que uma regra pode escolher, com a oferta de cada uma. No ar primeiro. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [resolver, r] = await Promise.all([offerResolver(dashboardId), ruleCampaigns(dashboardId)])
  return NextResponse.json({ campaigns: r.map((c) => {
    const offer = resolver.ofCampaign(String(c.object_id))
    return { id: String(c.object_id), name: String(c.name), account: String(c.account ?? ''), active: Number(c.active) === 1, offerId: offer ? resolver.idOf(offer) : null }
  }) })
})
