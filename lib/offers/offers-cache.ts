import type { Offer } from './offer-config'

const TTL_MS = 60_000
const cache = new Map<string, { until: number; offers: Promise<Offer[]> }>()

export function cachedOffers(dashboardId: string, load: () => Promise<Offer[]>) {
  const hit = cache.get(dashboardId)
  if (hit && hit.until > Date.now()) return hit.offers
  if (cache.size > 200) cache.clear()
  const offers = load()
  cache.set(dashboardId, { until: Date.now() + TTL_MS, offers })
  offers.catch(() => { if (cache.get(dashboardId)?.offers === offers) cache.delete(dashboardId) })
  return offers
}

/** Chamado em toda mutacao de ofertas. Sem id (a escrita nao sabe a operacao) limpa tudo. */
export function invalidateOffers(dashboardId?: string) {
  if (dashboardId) cache.delete(dashboardId)
  else cache.clear()
}
