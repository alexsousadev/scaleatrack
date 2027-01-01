import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { parseBase } from '../orders/integration-url'
import { HOST, call } from './directs'

/* Login do Instagram (Business Login): uma conta por autorizacao, sem Pagina do Facebook. */
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages']

export const igOAuthConfigured = () => Boolean(process.env.IG_APP_ID && process.env.IG_APP_SECRET)

export const baseUrl = (origin: string) => (parseBase(process.env.APP_URL) || parseBase(origin))!.origin
export const redirectUri = (origin: string) => `${baseUrl(origin)}/api/instagram/oauth/callback`

const sign = (v: string) => createHmac('sha256', process.env.IG_APP_SECRET || '').update(v).digest('base64url')

export function makeState(dashboardId: string, profileId: string) {
  const nonce = randomBytes(16).toString('hex')
  const body = Buffer.from(JSON.stringify({ d: dashboardId, p: profileId, n: nonce, e: Date.now() + 600_000 })).toString('base64url')
  return { state: `${body}.${sign(body)}`, nonce }
}

export function readState(state: string, nonce: string | undefined) {
  const [body, mac] = state.split('.')
  if (!body || !mac || !nonce) return null
  const a = Buffer.from(mac), b = Buffer.from(sign(body))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString())
    return s.n === nonce && s.e > Date.now() ? { dashboardId: String(s.d), profileId: String(s.p) } : null
  } catch {
    return null
  }
}

export function authorizeUrl(redirect: string, state: string) {
  const u = new URL('https://www.instagram.com/oauth/authorize')
  u.search = new URLSearchParams({
    client_id: process.env.IG_APP_ID!, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(','), state,
    // Pede o login de novo, para poder escolher outra conta em cada perfil.
    force_reauth: 'true',
  }).toString()
  return u.href
}

/** Codigo -> token curto -> token de 60 dias. */
export async function exchangeCode(code: string, redirect: string) {
  const res = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: process.env.IG_APP_ID!, client_secret: process.env.IG_APP_SECRET!,
      grant_type: 'authorization_code', redirect_uri: redirect, code,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  const json: any = await res.json().catch(() => null)
  const short = String(json?.data?.[0]?.access_token ?? json?.access_token ?? '')
  if (!res.ok || !short) throw new Error(String(json?.error_message || 'O Instagram não devolveu o token.').slice(0, 300))
  const query = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: process.env.IG_APP_SECRET!, access_token: short })
  const long = await call<{ access_token?: string }>(`${HOST}/access_token?${query}`, short)
  if (!long.access_token) throw new Error('O Instagram não devolveu o token de longa duração.')
  return long.access_token
}
