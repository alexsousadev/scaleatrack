import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { parseBase } from '../orders/integration-url'
import { API, call, type IgAccount } from './directs'

/* Login do Facebook: uma autorizacao libera as Paginas e as contas do Instagram ligadas a elas. */
const SCOPES = [
  'instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages', 'instagram_content_publish', 'pages_manage_posts',
  'pages_show_list', 'pages_read_engagement', 'pages_manage_metadata', 'pages_messaging', 'business_management',
]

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
  const u = new URL('https://www.facebook.com/v27.0/dialog/oauth')
  const query = new URLSearchParams({ client_id: process.env.IG_APP_ID!, redirect_uri: redirect, response_type: 'code', state, auth_type: 'rerequest' })
  // Apps com "Login do Facebook para Empresas" podem exigir uma configuracao no lugar da lista de permissoes.
  if (process.env.IG_LOGIN_CONFIG_ID) query.set('config_id', process.env.IG_LOGIN_CONFIG_ID)
  else query.set('scope', SCOPES.join(','))
  u.search = query.toString()
  return u.href
}

async function token(params: Record<string, string>) {
  const query = new URLSearchParams({ client_id: process.env.IG_APP_ID!, client_secret: process.env.IG_APP_SECRET!, ...params })
  const res = await fetch(`${API}/oauth/access_token?${query}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json?.access_token) throw new Error(String(json?.error?.message || 'O Facebook não devolveu o token.').slice(0, 300))
  return String(json.access_token)
}

/** Codigo -> token longo do usuario -> contas do Instagram de cada Pagina, com o token da Pagina (nao vence). */
export async function listAccounts(code: string, redirect: string, missing: string[] = []): Promise<IgAccount[]> {
  const short = await token({ redirect_uri: redirect, code })
  const user = await token({ grant_type: 'fb_exchange_token', fb_exchange_token: short })
  // Diz o que a pessoa nao liberou, para nao descobrir so na hora de publicar.
  await call<{ data?: { permission: string; status: string }[] }>(`${API}/me/permissions`, user)
    .then(({ data = [] }) => {
      const granted = new Set(data.filter((p) => p.status === 'granted').map((p) => p.permission))
      if (data.length) missing.push(...SCOPES.filter((s) => !granted.has(s)))
    })
    .catch((e) => console.error('Direct, permissoes:', (e as Error).message))
  const pages = new Map<string, any>()
  const fields = 'id,access_token,instagram_business_account{id,username,name,followers_count}'
  const add = (list: any[] = []) => { for (const p of list) if (p?.id && !pages.get(String(p.id))?.access_token) pages.set(String(p.id), p) }
  const each = async (start: string, use: (rows: any[]) => void) => {
    let url: string | undefined = start
    for (let n = 0; url && n < 10; n++) {
      const json: any = await call(url, user)
      use(json.data ?? [])
      url = json.paging?.next
    }
  }
  await each(`${API}/me/accounts?fields=${fields}&limit=100`, add)
  // Paginas de portfolio empresarial nem sempre aparecem em me/accounts.
  await each(`${API}/me/businesses?fields=owned_pages.limit(100){${fields}},client_pages.limit(100){${fields}}&limit=50`, (rows) => {
    for (const b of rows) { add(b.owned_pages?.data); add(b.client_pages?.data) }
  }).catch((e) => console.error('Direct, portfolios:', (e as Error).message))

  const out = new Map<string, IgAccount>()
  for (const p of pages.values()) {
    const ig = p.instagram_business_account
    if (!ig?.id || !ig.username || !p.access_token) continue
    out.set(String(ig.id), { igId: String(ig.id), pageId: String(p.id), token: String(p.access_token), username: String(ig.username), name: String(ig.name ?? ''), followers: ig.followers_count ?? null })
  }
  return [...out.values()]
}
