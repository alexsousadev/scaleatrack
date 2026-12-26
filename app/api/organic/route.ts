import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { findOffer, offerIds } from '@/lib/offers/offer-config'
import { CHANNELS, campaignSlug, httpUrl, newSlug, type Channel } from '@/lib/organic/organic-links'
import { organicLinkById, organicLinkStats, organicLinksOf, insertOrganicLink, setOrganicArchived } from '@/lib/repo/organic'
import { route, z } from '@/lib/http/route'
import { bad, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const n = (v: unknown) => Number(v || 0)

/** Com offerId: links da oferta e o que trouxeram no periodo. Sem offerId: lista simples para vincular vendas. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const offerId = q.get('offerId')
  if (!offerId) {
    const dashboardId = q.get('dashboardId') || ''
    await initDb()
    const rows = await organicLinksOf(dashboardId)
    return NextResponse.json({ links: rows.map((l) => ({ id: l.id, channel: l.channel, placement: l.placement, campaign: l.campaign, slug: l.slug, offer: l.offer_name })) })
  }
  const { dashboardId, range, currency } = await readContext(req)
  const offer = await findOffer(dashboardId, offerId)
  if (!offer) return bad('Oferta não encontrada.', 404)
  const rows = await organicLinkStats(dashboardId, offerIds(offer), range.fromUtc, range.toUtc, q.get('archived') === '1')
  const links = rows.map((l) => {
    const visits = n(l.visits), sales = n(l.sales)
    return {
      id: l.id, channel: l.channel, placement: l.placement, campaign: l.campaign, slug: l.slug, targetUrl: l.target_url, archived: !!n(l.archived), createdAt: l.created_at,
      clicks: n(l.clicks), visits, checkouts: n(l.checkouts), sales, revenue: n(l.revenue), conversion: visits ? sales / visits : null,
    }
  })
  const byChannel = new Map<string, { channel: string; links: number; clicks: number; visits: number; checkouts: number; sales: number; revenue: number }>()
  for (const l of links) {
    const row = byChannel.get(l.channel) ?? { channel: l.channel, links: 0, clicks: 0, visits: 0, checkouts: 0, sales: 0, revenue: 0 }
    row.links++; row.clicks += l.clicks; row.visits += l.visits; row.checkouts += l.checkouts; row.sales += l.sales; row.revenue += l.revenue
    byChannel.set(l.channel, row)
  }
  return NextResponse.json({
    currency, links,
    channels: [...byChannel.values()].map((c) => ({ ...c, conversion: c.visits ? c.sales / c.visits : null })).sort((a, b) => b.revenue - a.revenue || b.clicks - a.clicks),
  })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), offerId: z.any().optional(), channel: z.any().optional(), placement: z.any().optional(), campaign: z.any().optional(), targetUrl: z.any().optional() }) }, async ({ body }) => {
  const dashboardId = String(body.dashboardId || '')
  await initDb()
  const offer = await findOffer(dashboardId, String(body.offerId || ''))
  if (!offer) return bad('Oferta não encontrada.', 404)
  const channel = String(body.channel || '')
  if (!(CHANNELS as readonly string[]).includes(channel)) return bad('Escolha o canal: Instagram, WhatsApp, TikTok ou outro.')
  const placement = campaignSlug(body.placement).slice(0, 30)
  if (!placement) return bad('Informe onde o link vai ficar (bio, stories, grupo...).')
  const campaign = campaignSlug(body.campaign)
  if (!campaign) return bad('Dê um nome para a campanha.')
  const target = httpUrl(body.targetUrl)
  if (!target) return bad('O destino precisa ser uma página que comece com http:// ou https://')
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = newId()
    try {
      await insertOrganicLink({ id, dashboard_id: dashboardId, offer_id: offer.id, channel: channel as Channel, placement, campaign, slug: newSlug(), target_url: target.toString() })
      return NextResponse.json({ id })
    } catch (e) {
      if (!/unique/i.test(String((e as Error)?.message))) throw e
    }
  }
  return bad('Não foi possível gerar o link curto. Tente de novo.', 500)
})

const PatchBody = z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), archived: z.any().optional(), orderId: z.any().optional() })

export const PATCH = route({ auth: 'panel', body: PatchBody }, async ({ body }) => {
  await initDb()
  const dashboardId = String(body.dashboardId || ''), id = String(body.id || '')
  if (!(await organicLinkById(dashboardId, id))) return bad('Link não encontrado.', 404)
  await setOrganicArchived(dashboardId, id, body.archived !== false)
  return NextResponse.json({ ok: true })
})
