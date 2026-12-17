import { domainAllowed } from './attribution'
import { db } from './db'

const list = (v: unknown): string[] => {
  try { const j = JSON.parse(String(v || '[]')); return Array.isArray(j) ? j.map(String) : [] } catch { return [] }
}

export type Offer = { status: 'active' | 'paused'; id: string; name: string; products: string[]; pageUrl: string; checkoutPlatform: string; checkoutLinks: string[]; doneSteps: string[]; createdAt: string }

export const parseOffer = (r: any): Offer => ({
  status: r.status === 'paused' ? 'paused' : 'active', id: String(r.id), name: String(r.name), products: list(r.products), pageUrl: String(r.page_url || ''), checkoutPlatform: String(r.checkout_platform || ''),
  checkoutLinks: list(r.checkout_links), doneSteps: list(r.done_steps), createdAt: String(r.created_at),
})

export async function listOffers(dashboardId: string): Promise<Offer[]> {
  const r = await db.execute({ sql: `SELECT * FROM offers WHERE dashboard_id = ? ORDER BY created_at DESC`, args: [dashboardId] })
  return (r.rows as any[]).map(parseOffer)
}

export async function findOffer(dashboardId: string, id: string | null): Promise<Offer | null> {
  if (!id) return null
  const r = await db.execute({ sql: `SELECT * FROM offers WHERE dashboard_id = ? AND id = ?`, args: [dashboardId, id] })
  return r.rows[0] ? parseOffer(r.rows[0]) : null
}

/** "Economía en Claro + BONOS" e "economia en claro" sao a mesma oferta. */
export const nameKey = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*\+\s*bon(o|os|us)\s*$/, '').replace(/\s+/g, ' ').trim()

/** A oferta e o proprio produto: liga pelo nome. Vinculos gravados antes continuam valendo. */
export function offerOfProduct(offers: Offer[], product: string | null | undefined): Offer | undefined {
  if (!product) return undefined
  const key = nameKey(product)
  return offers.find((o) => o.products.includes(product)) ?? offers.find((o) => nameKey(o.name) === key)
}

/** Pixels que valem para a oferta. Sem pixel proprio (ou sem oferta), usa os gerais da operacao. */
export async function pixelsFor(dashboardId: string, offerId: string | null) {
  const r = await db.execute({
    sql: `SELECT p.*, (SELECT group_concat(t.platform_pixel_id) FROM pixel_targets t WHERE t.pixel_id = p.id) AS meta_ids
          FROM pixels p WHERE p.dashboard_id = ? AND (p.offer_id IS NULL OR p.offer_id = ?)`,
    args: [dashboardId, offerId ?? ''],
  })
  const rows = r.rows as any[]
  const own = rows.filter((p) => p.offer_id)
  return (own.length ? own : rows).filter((p) => p.enabled)
}

/** Oferta de uma venda: primeiro pelo produto cadastrado, depois pela pagina que a pessoa visitou. */
export async function offerOfSale(dashboardId: string, product: string | null | undefined, visitOfferId: string | null | undefined) {
  const offers = await listOffers(dashboardId)
  return (offerOfProduct(offers, product) ?? offers.find((o) => o.id === visitOfferId))?.id ?? null
}

/** Compra conhece a pagina de origem: um pixel restrito a outro dominio fica de fora. */
export const pixelAllowed = (pixel: any, url: string | null | undefined) => !url || domainAllowed(pixel.allowed_domain, url)
