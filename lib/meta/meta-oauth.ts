import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'
import { db, initDb, newId } from '../db'
import { GRAPH, listMetaAdAccountsWithDiagnostics } from './meta'
import { MetaApiError, metaRequest } from './client'
import { seal } from '../auth/secret-box'
import { parseBase } from '../orders/integration-url'

/** Permissoes pedidas no "Conectar com Facebook". */
export const META_SCOPES = ['ads_management', 'ads_read', 'business_management', 'pages_show_list', 'pages_read_engagement']

export const metaOAuthConfigured = () => Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET)

export function metaRedirectUri(req: NextRequest) {
  const base = parseBase(process.env.APP_URL) || parseBase(req.nextUrl.origin)
  return new URL('/api/integrations/meta-oauth/callback', base!.origin).href
}

const stateKey = () => process.env.META_APP_SECRET || process.env.PANEL_PASSWORD || 'scaletrack'
const sign = (v: string) => createHmac('sha256', stateKey()).update(v).digest('base64url')

/** state = dashboardId.nonce.assinatura; o nonce tambem vai num cookie para amarrar ao navegador. */
export function makeState(dashboardId: string) {
  const nonce = randomBytes(16).toString('base64url')
  const body = `${Buffer.from(dashboardId).toString('base64url')}.${nonce}`
  return { state: `${body}.${sign(body)}`, nonce }
}

export function readState(state: string, cookieNonce: string | undefined): string | null {
  const [d, nonce, mac] = state.split('.')
  if (!d || !nonce || !mac || nonce !== cookieNonce) return null
  const want = Buffer.from(sign(`${d}.${nonce}`)), got = Buffer.from(mac)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  return Buffer.from(d, 'base64url').toString()
}

export function metaAuthUrl(redirectUri: string, state: string) {
  const u = new URL(`https://www.facebook.com/${GRAPH.split('/').pop()}/dialog/oauth`)
  u.searchParams.set('client_id', process.env.META_APP_ID!)
  u.searchParams.set('redirect_uri', redirectUri)
  u.searchParams.set('state', state)
  u.searchParams.set('response_type', 'code')
  // Login do Facebook para Empresas: a configuracao define permissoes e pode emitir token que nao expira.
  if (process.env.META_LOGIN_CONFIG_ID) u.searchParams.set('config_id', process.env.META_LOGIN_CONFIG_ID)
  else {
    u.searchParams.set('scope', META_SCOPES.join(','))
    u.searchParams.set('auth_type', 'rerequest')
  }
  return u.href
}

async function graphGet(url: URL) {
  try {
    return await metaRequest<any>(url)
  } catch (e) {
    if (e instanceof MetaApiError && !e.network) throw e.withMessage(`Meta API: ${e.message}`)
    throw e
  }
}

export async function exchangeCode(code: string, redirectUri: string): Promise<string> {
  const u = new URL(`${GRAPH}/oauth/access_token`)
  u.searchParams.set('client_id', process.env.META_APP_ID!)
  u.searchParams.set('client_secret', process.env.META_APP_SECRET!)
  u.searchParams.set('redirect_uri', redirectUri)
  u.searchParams.set('code', code)
  return (await graphGet(u)).access_token
}

/** Token curto (1-2h) -> longo (~60 dias). Sem app configurado ou se a Meta recusar, devolve o original. */
export async function extendToken(token: string): Promise<{ token: string; expiresAt: string | null }> {
  if (!metaOAuthConfigured()) return { token, expiresAt: null }
  try {
    const u = new URL(`${GRAPH}/oauth/access_token`)
    u.searchParams.set('grant_type', 'fb_exchange_token')
    u.searchParams.set('client_id', process.env.META_APP_ID!)
    u.searchParams.set('client_secret', process.env.META_APP_SECRET!)
    u.searchParams.set('fb_exchange_token', token)
    const j = await graphGet(u)
    const next = String(j.access_token || token)
    return { token: next, expiresAt: await tokenExpiry(next) }
  } catch {
    return { token, expiresAt: await tokenExpiry(token) }
  }
}

/** Data de expiracao pelo debug_token; null = nao expira ou desconhecido. */
export async function tokenExpiry(token: string): Promise<string | null> {
  if (!metaOAuthConfigured()) return null
  try {
    const u = new URL(`${GRAPH}/debug_token`)
    u.searchParams.set('input_token', token)
    u.searchParams.set('access_token', `${process.env.META_APP_ID}|${process.env.META_APP_SECRET}`)
    const d = (await graphGet(u)).data || {}
    const at = Number(d.expires_at || 0)
    return at > 0 ? new Date(at * 1000).toISOString() : null
  } catch {
    return null
  }
}

/** Importa as contas do token na operacao e aplica o token as mesmas contas em todas as operacoes. */
export async function importMetaToken(dashboardId: string, rawToken: string, profileName?: string | null) {
  const { token, expiresAt } = await extendToken(rawToken)
  const { accounts, diagnostics } = await listMetaAdAccountsWithDiagnostics(token)
  await initDb()
  const sealed = seal(token)
  for (const a of accounts) {
    await db.execute({
      sql: `INSERT INTO ad_accounts (
              id, dashboard_id, platform, profile_name, business_id, business_name, account_id,
              name, currency, account_status, access_token, token_expires_at, enabled
            )
            VALUES (?,?, 'meta', ?,?,?,?,?,?,?,?,?, 0)
            ON CONFLICT (dashboard_id, platform, account_id) DO UPDATE SET
              profile_name = COALESCE(excluded.profile_name, ad_accounts.profile_name),
              business_id = COALESCE(excluded.business_id, ad_accounts.business_id),
              business_name = COALESCE(excluded.business_name, ad_accounts.business_name),
              name = excluded.name,
              currency = excluded.currency,
              account_status = excluded.account_status,
              access_token = excluded.access_token,
              token_expires_at = excluded.token_expires_at`,
      args: [newId(), dashboardId, profileName ?? null, a.businessId, a.businessName, a.accountId, a.name, a.currency, a.accountStatus, sealed, expiresAt],
    })
  }
  // A mesma conta pode estar em outras operacoes com o token antigo (vencido): o token novo provou acesso.
  let refreshed = 0
  if (accounts.length) {
    const r = await db.execute({
      sql: `UPDATE ad_accounts SET access_token = ?, token_expires_at = ? WHERE platform = 'meta' AND dashboard_id <> ? AND account_id IN (SELECT value FROM json_each(?))`,
      args: [sealed, expiresAt, dashboardId, JSON.stringify(accounts.map((a) => a.accountId))],
    })
    refreshed = r.rowsAffected
  }
  return { imported: accounts.length, refreshed, expiresAt, diagnostics }
}

