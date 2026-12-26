const MULTI_TENANT_SUFFIXES = new Set([
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'herokuapp.com',
  'github.io',
  'onrender.com',
  'fly.dev',
  'railway.app',
])

const TWO_LEVEL_PUBLIC = /^(com|net|org|gov|edu|co)\.[a-z]{2}$/i
const COOKIE_VALUE_RE = /^[A-Za-z0-9._-]{4,200}$/
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

function stripPort(host: string): string {
  const clean = host.trim().toLowerCase().replace(/\.+$/, '')
  if (!clean) return ''
  // IPv6 entre colchetes.
  if (clean.startsWith('[')) return clean
  return clean.split(':')[0]
}

/**
 * Dominio raiz compartilhavel entre subdominios (ex.: lp.site.com.br e t.site.com.br -> site.com.br).
 * Plataformas compartilhadas (*.vercel.app etc.) nunca compartilham raiz entre clientes diferentes.
 */
export function rootDomainOf(hostname: string): string | null {
  const h = stripPort(hostname)
  if (!h || h === 'localhost' || h.includes(':') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return null
  const parts = h.split('.').filter(Boolean)
  if (parts.length < 2) return null

  const lastTwo = parts.slice(-2).join('.')
  if (MULTI_TENANT_SUFFIXES.has(lastTwo)) return h
  if (TWO_LEVEL_PUBLIC.test(lastTwo)) return parts.length >= 3 ? parts.slice(-3).join('.') : null
  return lastTwo
}

export function sameRootDomain(originHeader: string | null, hostHeader: string | null): {
  same: boolean
  origin: string | null
  rootDomain: string | null
  secure: boolean
} {
  if (!originHeader || !hostHeader) return { same: false, origin: null, rootDomain: null, secure: false }
  let url: URL
  try {
    url = new URL(originHeader)
  } catch {
    return { same: false, origin: null, rootDomain: null, secure: false }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { same: false, origin: null, rootDomain: null, secure: false }
  }

  const originHost = stripPort(url.hostname)
  const reqHost = stripPort(hostHeader.split(',')[0])
  if (!originHost || !reqHost) return { same: false, origin: null, rootDomain: null, secure: false }

  const secure = url.protocol === 'https:'
  if (originHost === reqHost) {
    return { same: true, origin: url.origin, rootDomain: rootDomainOf(reqHost), secure }
  }
  const oRoot = rootDomainOf(originHost)
  const rRoot = rootDomainOf(reqHost)
  if (oRoot && rRoot && oRoot === rRoot) {
    return { same: true, origin: url.origin, rootDomain: rRoot, secure }
  }
  return { same: false, origin: url.origin, rootDomain: null, secure }
}

export function corsHeaders(
  originHeader: string | null,
  hostHeader: string | null,
  opts?: { methods?: string; allowHeaders?: string; cacheControl?: string }
): { headers: Record<string, string>; same: boolean; rootDomain: string | null; secure: boolean } {
  const match = sameRootDomain(originHeader, hostHeader)
  const headers: Record<string, string> = { Vary: 'Origin' }

  if (match.same && match.origin) {
    headers['Access-Control-Allow-Origin'] = match.origin
    headers['Access-Control-Allow-Credentials'] = 'true'
    if (opts?.cacheControl) headers['Cache-Control'] = opts.cacheControl.replace(/\bpublic\b/i, 'private')
  } else {
    headers['Access-Control-Allow-Origin'] = '*'
    if (opts?.cacheControl) headers['Cache-Control'] = opts.cacheControl
  }
  if (opts?.methods) headers['Access-Control-Allow-Methods'] = opts.methods
  if (opts?.allowHeaders) headers['Access-Control-Allow-Headers'] = opts.allowHeaders

  return { headers, same: match.same, rootDomain: match.rootDomain, secure: match.secure }
}

/**
 * Emite cookies first-party HTTP (sem HttpOnly para t.js e fbevents.js continuarem lendo).
 * Valores sao validados para impedir injecao de cabecalho.
 */
export function firstPartyCookieHeaders(
  rootDomain: string | null,
  secure: boolean,
  cookies: { visitorId?: string | null; fbp?: string | null; fbc?: string | null }
): string[] {
  const out: string[] = []
  const suffix = `; Path=/; SameSite=Lax${rootDomain ? `; Domain=.${rootDomain}` : ''}${secure ? '; Secure' : ''}`
  const entries: [string, string | null | undefined, number][] = [
    ['_rt_vid', cookies.visitorId, 365 * 86400],
    ['_fbp', cookies.fbp, 90 * 86400],
    ['_fbc', cookies.fbc, 90 * 86400],
  ]
  for (const [name, raw, maxAge] of entries) {
    if (!raw || !COOKIE_VALUE_RE.test(raw)) continue
    out.push(`${name}=${raw}; Max-Age=${maxAge}${suffix}`)
  }
  return out
}

export function cleanTrackingDomain(raw: unknown): { value: string | null; error?: string } {
  const s = String(raw ?? '').trim().toLowerCase()
  if (!s) return { value: null }
  const stripped = s.replace(/^https?:\/\//i, '').split(/[/?#]/)[0].split(':')[0].replace(/\.+$/, '')
  if (!stripped || stripped.length > 253 || !HOSTNAME_RE.test(stripped)) {
    return { value: null, error: 'Informe um subdomínio válido (ex.: t.seudominio.com).' }
  }
  return { value: stripped }
}
