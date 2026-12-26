import type { Utms } from './utm'

/**
 * Codigos de rastreamento que viajam ate o checkout.
 *
 * rt1-<visitante>-<campanha>-<conjunto>-<anuncio>-<origem>
 *   Gerado pelo t.js. So letras, numeros e hifen, pra passar intacto em sck/xcod.
 *
 * FB[jLj6a<clique>]hQwK21wXxR<campanha>hQwK21wXxR<conjunto>hQwK21wXxR<anuncio>hQwK21wXxR<posicionamento>
 *   Usado por outros rastreadores. Cada parte e "nome|id" ou so o id.
 */
const PACK_SEPARATOR = 'hQwK21wXxR'
const CLICK_SEPARATOR = 'jLj6a'
const RT_CODE = /rt1-([0-9a-f]{32})-(\d+)-(\d+)-(\d+)-([a-z0-9]*)/i
const RT_SUFFIX = /::rt-([0-9a-f]{32})$/i

/** O t.js usa uuid com hifen; o codigo viaja sem. Normaliza pra comparar. */
export function normalizeVisitorId(value: unknown): string | null {
  const id = String(value ?? '').trim().toLowerCase()
  if (!id) return null
  return /^[0-9a-f-]{32,36}$/.test(id) ? id.replace(/-/g, '') : id.slice(0, 64)
}

export function unpackTrackingCode(value?: string | null): { utms: Utms; visitorId: string | null } | null {
  const raw = String(value ?? '')
  const own = raw.match(RT_CODE)
  if (own) {
    const id = (v: string) => (v === '0' ? null : v)
    return {
      visitorId: own[1].toLowerCase(),
      utms: { utm_source: own[5] || null, utm_campaign: id(own[2]), utm_medium: id(own[3]), utm_content: id(own[4]) },
    }
  }
  if (raw.includes(PACK_SEPARATOR)) {
    const [source, campaign, adset, ad, placement] = raw.split(PACK_SEPARATOR)
    return {
      visitorId: null,
      utms: {
        utm_source: source.split(CLICK_SEPARATOR)[0] || null,
        utm_campaign: campaign || null, utm_medium: adset || null, utm_content: ad || null, utm_term: placement || null,
      },
    }
  }
  return null
}

/**
 * Alguns checkouts devolvem as UTMs com um sufixo: "anuncio|123::PAZXh0...::".
 * Sem separar, o id do anuncio era descartado.
 */
export function splitUtmSuffix(value: string): { value: string; fbclid: string | null; visitorId: string | null } {
  const cut = value.indexOf('::')
  if (cut === -1) return { value, fbclid: null, visitorId: null }
  const suffix = value.slice(cut + 2).replace(/::$/, '')
  return {
    value: value.slice(0, cut),
    fbclid: /^(PAZ|IwA)|_aem_/.test(suffix) ? suffix.split('::')[0] : null,
    visitorId: value.match(RT_SUFFIX)?.[1].toLowerCase() ?? null,
  }
}

/** fb.1.<timestamp>.<fbclid> */
export function fbclidFromFbc(fbc?: string | null): string | null {
  const m = String(fbc ?? '').match(/^fb\.\d+\.\d+\.(.+)$/)
  return m ? m[1] : null
}

/** Pagina sem www, parametros e barra final: compara o destino do anuncio com a pagina da oferta. */
export function landingKey(url: string | null | undefined): string | null {
  try {
    const u = new URL(String(url))
    return (u.hostname.replace(/^www\./, '') + u.pathname).toLowerCase().replace(/\/+$/, '')
  } catch {
    return null
  }
}

/** "utm_source=x" com dominio permitido: mesma regra no servidor e no t.js. */
export function domainAllowed(allowed: string | null | undefined, url: string | null | undefined): boolean {
  const rules = String(allowed ?? '').split(/[\n,]+/).map((r) => r.replace(/^https?:\/\//i, '').toLowerCase().trim()).filter(Boolean)
  if (!rules.length) return true
  let parsed: URL
  try { parsed = new URL(String(url)) } catch { return false }
  return rules.some((rule) => {
    const slash = rule.indexOf('/')
    const host = slash >= 0 ? rule.slice(0, slash) : rule
    const path = slash >= 0 ? rule.slice(slash) : ''
    // "/curso" libera /curso e /curso/..., nao /curso-2
    const base = path.replace(/\/+$/, '')
    const pathname = parsed.pathname.toLowerCase()
    return (parsed.hostname === host || parsed.hostname.endsWith(`.${host}`)) && (!base || pathname === base || pathname.startsWith(`${base}/`))
  })
}
