import { domainAllowed, landingKey } from '../tracking/attribution'
import { db } from '../db'
import { typedRows } from '../db/query'
import type { PixelRow } from '../db/types'

const list = (v: unknown): string[] => {
  try { const j = JSON.parse(String(v || '[]')); return Array.isArray(j) ? j.map(String) : [] } catch { return [] }
}

export const OFFER_STAGES = ['test', 'analysis', 'prescale', 'scale'] as const
export type OfferStage = (typeof OFFER_STAGES)[number]

export type Offer = { stage: OfferStage | null; stageSince: string | null; status: 'active' | 'paused'; id: string; name: string; products: string[]; pageUrl: string; checkoutPlatform: string; checkoutLinks: string[]; doneSteps: string[]; createdAt: string; merged?: Offer[] }

export const parseOffer = (r: any): Offer => ({
  stage: (OFFER_STAGES as readonly string[]).includes(String(r.stage)) ? (r.stage as OfferStage) : null, stageSince: r.stage_since ? String(r.stage_since) : null,
  status: r.status === 'paused' ? 'paused' : 'active', id: String(r.id), name: String(r.name), products: list(r.products), pageUrl: String(r.page_url || ''), checkoutPlatform: String(r.checkout_platform || ''),
  checkoutLinks: list(r.checkout_links), doneSteps: list(r.done_steps), createdAt: String(r.created_at),
})

export async function listOffers(dashboardId: string): Promise<Offer[]> {
  const r = await db.execute({ sql: `SELECT * FROM offers WHERE dashboard_id = ? ORDER BY created_at DESC`, args: [dashboardId] })
  return foldMerged(r.rows)
}

/** Ofertas juntadas ficam dentro da principal. Se a principal sumiu, voltam a ser independentes. */
export function foldMerged(rows: any[]): Offer[] {
  const ids = new Set(rows.map((r) => String(r.id)))
  const into = (r: any) => (r.merged_into && ids.has(String(r.merged_into)) ? String(r.merged_into) : null)
  return rows.filter((r) => !into(r)).map((r) => ({ ...parseOffer(r), merged: rows.filter((m) => into(m) === String(r.id)).map(parseOffer) }))
}

/** A propria oferta e as juntadas a ela. */
export const withMerged = (offer: Offer) => [offer, ...(offer.merged ?? [])]
export const offerIds = (offer: Offer) => withMerged(offer).map((o) => o.id)

export async function findOffer(dashboardId: string, id: string | null): Promise<Offer | null> {
  if (!id) return null
  // Id de oferta juntada (script ou link antigo) responde pela principal.
  return (await listOffers(dashboardId)).find((o) => offerIds(o).includes(id)) ?? null
}

/** "Economía en Claro + BONOS" e "economia en claro" sao a mesma oferta. */
export const nameKey = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*\+\s*bon(o|os|us)\s*$/, '').replace(/\s+/g, ' ').trim()

/** A oferta e o proprio produto: liga pelo nome. Vinculos gravados antes continuam valendo. */
export function offerOfProduct(offers: Offer[], product: string | null | undefined): Offer | undefined {
  if (!product) return undefined
  const key = nameKey(product)
  return offers.find((o) => withMerged(o).some((m) => m.products.includes(product))) ?? offers.find((o) => withMerged(o).some((m) => nameKey(m.name) === key))
}

/** Pixels que valem para a oferta. Sem pixel proprio (ou sem oferta), usa os gerais da operacao. */
export type PixelWithTargets = PixelRow & { meta_ids: string | null }

export async function pixelsFor(dashboardId: string, offerId: string | null) {
  const r = await db.execute({
    sql: `SELECT p.*, (SELECT group_concat(t.platform_pixel_id) FROM pixel_targets t WHERE t.pixel_id = p.id) AS meta_ids
          FROM pixels p WHERE p.dashboard_id = ? AND (p.offer_id IS NULL OR p.offer_id = ? OR p.offer_id IN (SELECT id FROM offers WHERE merged_into = ?))`,
    args: [dashboardId, offerId ?? '', offerId ?? ''],
  })
  const rows = typedRows<PixelWithTargets>(r)
  // Pixel da principal primeiro; sem ele, o das ofertas juntadas.
  const main = rows.filter((p) => p.offer_id === offerId)
  const own = main.length ? main : rows.filter((p) => p.offer_id)
  return (own.length ? own : rows).filter((p) => p.enabled)
}

/** Oferta ativa pela URL da pagina (ignora query/barra final). Ambigua -> null. */
export async function offerOfPage(dashboardId: string, url: string | null): Promise<Offer | null> {
  const key = landingKey(url)
  if (!key) return null
  const hits = (await listOffers(dashboardId)).filter(
    (o) => o.status === 'active' && landingKey(/^https?:\/\//i.test(o.pageUrl) ? o.pageUrl : `https://${o.pageUrl}`) === key,
  )
  return hits.length === 1 ? hits[0] : null
}

/** Oferta de uma venda: primeiro pelo produto cadastrado, depois pela pagina que a pessoa visitou. */
export async function offerOfSale(dashboardId: string, product: string | null | undefined, visitOfferId: string | null | undefined) {
  const offers = await listOffers(dashboardId)
  return (offerOfProduct(offers, product) ?? offers.find((o) => !!visitOfferId && offerIds(o).includes(visitOfferId)))?.id ?? null
}

/** Compra conhece a pagina de origem: um pixel restrito a outro dominio fica de fora. */
export const pixelAllowed = (pixel: any, url: string | null | undefined) => !url || domainAllowed(pixel.allowed_domain, url)
