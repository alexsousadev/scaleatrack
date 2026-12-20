/** Extrai o dominio do site (sem www.) a partir da URL da pagina da oferta. */
export function hostingerSiteFromUrl(raw?: string | null): string | null {
  const value = String(raw || '').trim()
  if (!value) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:/i.test(value)) return null
  const normalized = /^https?:\/\//i.test(value) ? value : `https://${value}`
  try {
    const u = new URL(normalized)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
    // Precisa ser um dominio valido com TLD alfabetico (evita localhost, IPs ou texto solto).
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(host)) return null
    if (!/[a-z]/i.test(host.split('.').pop() || '')) return null
    return host
  } catch {
    return null
  }
}

/** Monta o destino de edicao do site no hPanel da Hostinger (pageUrl com fallback para adLanding). */
export function hostingerWebsite(url?: string | null, fallback?: string | null): { site: string; url: string } | null {
  const site = hostingerSiteFromUrl(url) ?? hostingerSiteFromUrl(fallback)
  return site ? { site, url: `https://hpanel.hostinger.com/websites/${encodeURIComponent(site)}` } : null
}
