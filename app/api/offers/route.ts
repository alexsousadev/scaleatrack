import { seal, secretSuffix } from '@/lib/auth/secret-box'
import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { trackingDomain } from '@/lib/repo/settings'
import { organicLinkCounts } from '@/lib/repo/organic'
import { adLandings, connectedHooks, deleteOffer, insertOffer, insertOfferPixel, mergeOffers, offerPixel, pixelsByOffer, removeOfferPixel, setOfferProducts, soldProducts, splitOffer, updateOfferColumns, updatePixelTarget, visitTotalsByOffer } from '@/lib/repo/offers'
import { findOffer, listOffers, nameKey, OFFER_STAGES, TRAFFIC_MODES, offerIds, offerOfProduct } from '@/lib/offers/offer-config'
import { offerResolver } from '@/lib/offers/offers'
import { route, z } from '@/lib/http/route'

import { bad } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MANUAL_STEPS = ['script', 'utms', 'pixel']

const strings = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))].slice(0, max) : [])
const isUrl = (v: string) => { try { return /^https?:$/.test(new URL(v).protocol) } catch { return false } }

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [offers, pixels, visits, products, hooks, landings, resolver, domain, organic] = await Promise.all([
    listOffers(dashboardId),
    pixelsByOffer(dashboardId),
    visitTotalsByOffer(dashboardId),
    soldProducts(dashboardId),
    connectedHooks(dashboardId),
    adLandings(dashboardId),
    offerResolver(dashboardId),
    trackingDomain(dashboardId),
    organicLinkCounts(dashboardId),
  ])
  // Pagina para quem nao cadastrou: o destino mais usado nos anuncios da oferta (ativos pesam mais).
  const score = new Map<string, Map<string, number>>()
  for (const r of landings) {
    const offer = resolver.ofCampaign(String(r.campaign_id))
    if (!offer) continue
    const byUrl = score.get(offer) ?? new Map<string, number>()
    byUrl.set(String(r.landing), (byUrl.get(String(r.landing)) ?? 0) + Number(r.ads) + 10 * Number(r.active))
    score.set(offer, byUrl)
  }
  const adLanding = (name: string) => {
    const best = [...(score.get(name) ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0]
    return best ? `https://${best[0]}` : ''
  }
  const sold = products.filter((p) => !Number(p.bump)).map((p) => String(p.name))
  return NextResponse.json({
    offers: offers.map((o) => {
      const p = pixels.find((x) => x.offer_id === o.id)
      return {
        ...o,
        merged: (o.merged ?? []).map((m) => ({ id: m.id, name: m.name })),
        // Produtos de outro nome ligados a mao.
        linked: o.products.filter((p) => nameKey(p) !== nameKey(o.name)),
        products: [...new Set([...o.products, ...sold.filter((p) => offerOfProduct(offers, p)?.id === o.id)])],
        // O token nunca sai daqui, so o final dele.
        pixel: p ? { id: String(p.platform_pixel_id), tokenSuffix: secretSuffix(p.token_raw, 4), testCode: p.test_code || '' } : null,
        adLanding: adLanding(o.name),
        organicLinks: organic.filter((x) => offerIds(o).includes(String(x.offer_id))).reduce((sum, x) => sum + Number(x.total), 0),
        visits: (visits).filter((x) => offerIds(o).includes(String(x.offer_id))).reduce((sum, x) => sum + Number(x.total), 0),
      }
    }),
    products: products.map((p) => ({ name: String(p.name), sales: Number(p.sales), bump: !!Number(p.bump) })),
    // Nome antigo tambem conta: integracoes velhas foram gravadas como "generic".
    connected: [...new Set((hooks).flatMap((h) => [h.platform, h.name]).map((v) => String(v || '').toLowerCase()))],
    trackingDomain: domain,
  })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), name: z.any().optional(), products: z.any().optional(), pageUrl: z.any().optional(), trafficMode: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, name, products, pageUrl, trafficMode } = body
  const clean = String(name || '').trim().slice(0, 120)
  const page = String(pageUrl || '').trim()
  if (!dashboardId) return bad('Operação ausente.')
  if (!clean) return bad('Dê um nome para a oferta.')
  if (page && !isUrl(page)) return bad('A página de vendas precisa começar com https://')
  await initDb()
  const id = newId()
  await insertOffer(id, dashboardId, clean, strings(products, 50), page || null, (TRAFFIC_MODES as readonly string[]).includes(String(trafficMode)) ? String(trafficMode) : 'paid')
  return NextResponse.json({ id })
})

/** Atualiza so o que veio: cada etapa salva a propria parte. */
export const PATCH = route({ auth: 'panel', body: z.looseObject({ addProduct: z.any().optional(), addProducts: z.any().optional(), checkoutLinks: z.any().optional(), checkoutPlatform: z.any().optional(), dashboardId: z.any().optional(), done: z.any().optional(), id: z.any().optional(), mergeIds: z.any().optional(), name: z.any().optional(), pageUrl: z.any().optional(), pixel: z.any().optional(), products: z.any().optional(), removeProduct: z.any().optional(), splitId: z.any().optional(), stage: z.any().optional(), status: z.any().optional(), step: z.any().optional(), trafficMode: z.any().optional() }) }, async ({ body }) => {
  const b = body
  await initDb()
  const offer = await findOffer(String(b.dashboardId || ''), String(b.id || ''))
  if (!offer) return bad('Oferta não encontrada.', 404)

  const set: Record<string, string | null> = {}
  if (b.name !== undefined) {
    set.name = String(b.name).trim().slice(0, 120)
    if (!set.name) return bad('Dê um nome para a oferta.')
  }
  if (b.pageUrl !== undefined) {
    set.page_url = String(b.pageUrl).trim() || null
    if (set.page_url && !isUrl(set.page_url)) return bad('A página de vendas precisa começar com https://')
  }
  if ((TRAFFIC_MODES as readonly string[]).includes(String(b.trafficMode))) set.traffic_mode = String(b.trafficMode)
  if (b.status === 'active' || b.status === 'paused') set.status = b.status
  if (b.stage !== undefined) {
    const stage = (OFFER_STAGES as readonly string[]).includes(String(b.stage)) ? String(b.stage) : null
    set.stage = stage
    // Conta os dias desde que entrou na fase; trocar para a mesma nao zera.
    if (stage !== offer.stage) set.stage_since = stage ? new Date().toISOString().slice(0, 10) : null
  }
  const added = strings([b.addProduct ?? '', ...(Array.isArray(b.addProducts) ? b.addProducts : [])], 50)
  if (b.removeProduct) set.products = JSON.stringify(offer.products.filter((p) => p !== b.removeProduct))
  if (added.length) {
    set.products = JSON.stringify([...new Set([...offer.products, ...added])].slice(-50))
    // Um produto pertence a uma oferta so: sai de qualquer outra.
    const others = (await listOffers(String(b.dashboardId))).filter((o) => o.id !== offer.id && o.products.some((p) => added.includes(p)))
    if (others.length) await setOfferProducts(others.map((o) => ({ id: o.id, products: o.products.filter((p) => !added.includes(p)) })))
  }
  if (b.products !== undefined) set.products = JSON.stringify(strings(b.products, 50))
  if (b.checkoutPlatform !== undefined) set.checkout_platform = String(b.checkoutPlatform).slice(0, 30)
  if (b.checkoutLinks !== undefined) {
    const links = strings(b.checkoutLinks, 20)
    const wrong = links.find((l) => !isUrl(l))
    if (wrong) return bad(`Link inválido: ${wrong.slice(0, 80)}. Copie o endereço completo, com https://`)
    set.checkout_links = JSON.stringify(links)
  }
  if (b.step && MANUAL_STEPS.includes(b.step)) {
    const done = new Set(offer.doneSteps)
    if (b.done) done.add(b.step)
    else done.delete(b.step)
    set.done_steps = JSON.stringify([...done])
  }
  const mergeIds = strings(b.mergeIds, 50).filter((id) => id !== offer.id)
  if (mergeIds.length) {
    await mergeOffers(offer.id, b.dashboardId, mergeIds)
  }
  if (b.splitId) await splitOffer(b.dashboardId, String(b.splitId), offer.id)
  await updateOfferColumns(offer.id, set)

  if (b.pixel === null) await removeOfferPixel(offer.id)
  else if (b.pixel) {
    const metaId = String(b.pixel.id || '').trim()
    const token = String(b.pixel.token || '').trim()
    if (!/^\d{10,20}$/.test(metaId)) return bad('O ID do pixel tem só números. Copie do Gerenciador de Eventos.')
    const current = await offerPixel(offer.id)
    // Um token serve a um pixel: ao trocar o ID, o antigo nao vale mais.
    if (!token && !(current?.capi_token && current.platform_pixel_id === metaId)) return bad('Cole o token da API de Conversões deste pixel.')
    const testCode = String(b.pixel.testCode || '').trim() || null
    if (current) await updatePixelTarget(current.target, metaId, testCode, token ? seal(token) : null)
    else await insertOfferPixel({ id: newId(), targetId: newId(), dashboardId: b.dashboardId, offerId: offer.id, offerName: offer.name, platformPixelId: metaId, sealedToken: seal(token), testCode })
  }
  return NextResponse.json({ ok: true })
})

/** Apaga o cadastro e o pixel. Vendas e visitas continuam. */
export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  await initDb()
  const offer = await findOffer(q.get('dashboardId') || '', q.get('id') || '')
  if (!offer) return bad('Oferta não encontrada.', 404)
  await removeOfferPixel(offer.id)
  await deleteOffer(offer.id)
  return NextResponse.json({ ok: true })
})
