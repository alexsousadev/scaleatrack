/**
 * OAuth 2.1 do MCP (PKCE, cliente publico, registro dinamico), como pedem os conectores do Claude e do ChatGPT.
 * O painel e o servidor de autorizacao: a tela /mcp/autorizar pede o login do painel e o "Permitir".
 * Tokens ficam so como hash no banco.
 */
import { createHash, randomBytes } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { db, initDb, newId } from '../db'
import type { DbRow } from '../db/query'
import { parseBase } from '../orders/integration-url'

const ACCESS_DAYS = 30

export const hash = (v: string) => createHash('sha256').update(v).digest('hex')
const secret = (prefix: string) => `${prefix}_${randomBytes(32).toString('base64url')}`
const inDays = (d: number) => new Date(Date.now() + d * 864e5).toISOString()

/** Mesma correcao dos webhooks: aceita APP_URL como https//dominio, sem protocolo etc. */
export function baseUrl(req: NextRequest) {
  return (parseBase(process.env.APP_URL) || parseBase(req.nextUrl.origin))?.origin ?? req.nextUrl.origin
}
export const resourceUrl = (req: NextRequest) => `${baseUrl(req)}/api/mcp`

export function authServerMetadata(req: NextRequest) {
  const base = baseUrl(req)
  return {
    issuer: base,
    authorization_endpoint: `${base}/mcp/autorizar`,
    token_endpoint: `${base}/api/mcp/oauth/token`,
    registration_endpoint: `${base}/api/mcp/oauth/register`,
    revocation_endpoint: `${base}/api/mcp/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['read'],
  }
}

export function resourceMetadata(req: NextRequest) {
  return { resource: resourceUrl(req), authorization_servers: [baseUrl(req)], scopes_supported: ['read'], bearer_methods_supported: ['header'], resource_name: 'ScaleTrack' }
}

/** Aceita https, ou http so no proprio computador (Claude Code, Codex, Cursor). */
export function validRedirect(uri: string) {
  try {
    const u = new URL(uri)
    if (u.hash) return false
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  } catch {
    return false
  }
}

export async function registerClient(name: string, redirectUris: string[]) {
  await initDb()
  const id = `client_${newId()}${newId()}`
  // Cliente registrado ha mais de 24h que nunca chegou a ter codigo nem token: lixo de registro.
  await db.execute(`DELETE FROM mcp_clients WHERE created_at < datetime('now', '-1 day')
    AND id NOT IN (SELECT client_id FROM mcp_codes) AND id NOT IN (SELECT client_id FROM mcp_tokens)`)
  await db.execute({ sql: `INSERT INTO mcp_clients (id, name, redirect_uris) VALUES (?,?,?)`, args: [id, name.slice(0, 80) || 'IA', JSON.stringify(redirectUris)] })
  return id
}

export async function getClient(id: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT id, name, redirect_uris FROM mcp_clients WHERE id = ?`, args: [id] })
  const row: DbRow | undefined = r.rows[0]
  return row ? { id: String(row.id), name: String(row.name), redirectUris: JSON.parse(String(row.redirect_uris)) as string[] } : null
}

/** Nome amigavel: o cliente escolhe o proprio nome, entao a URL de retorno desempata. */
export function clientLabel(name: string, redirectUri: string) {
  const host = (() => { try { return new URL(redirectUri).hostname } catch { return '' } })()
  // Fronteira de rotulo DNS: evil-claude.ai nao vira "Claude".
  const isDomain = (d: string) => host === d || host.endsWith('.' + d)
  if (isDomain('claude.ai') || isDomain('claude.com')) return 'Claude'
  if (isDomain('chatgpt.com') || isDomain('openai.com')) return 'ChatGPT'
  return name || host || 'IA'
}

export async function createCode(clientId: string, dashboardId: string, redirectUri: string, challenge: string) {
  const code = secret('code')
  await db.execute({ sql: `DELETE FROM mcp_codes WHERE expires_at < ?`, args: [new Date().toISOString()] })
  await db.execute({
    sql: `INSERT INTO mcp_codes (code, client_id, dashboard_id, redirect_uri, challenge, expires_at) VALUES (?,?,?,?,?,?)`,
    args: [hash(code), clientId, dashboardId, redirectUri, challenge, new Date(Date.now() + 5 * 60e3).toISOString()],
  })
  return code
}

type TokenReply = { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }

async function issue(dashboardId: string, clientId: string, clientName: string, replaceId?: string): Promise<TokenReply> {
  const access = secret('mcp'), refresh = secret('mcpr')
  if (replaceId) {
    await db.execute({ sql: `UPDATE mcp_tokens SET access_hash = ?, refresh_hash = ?, expires_at = ? WHERE id = ?`, args: [hash(access), hash(refresh), inDays(ACCESS_DAYS), replaceId] })
  } else {
    await db.execute({
      sql: `INSERT INTO mcp_tokens (id, dashboard_id, client_id, client_name, access_hash, refresh_hash, expires_at) VALUES (?,?,?,?,?,?,?)`,
      args: [newId(), dashboardId, clientId, clientName, hash(access), hash(refresh), inDays(ACCESS_DAYS)],
    })
  }
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_DAYS * 86400, refresh_token: refresh, scope: 'read' }
}

export class OAuthError extends Error {
  constructor(public code: string, message: string) { super(message) }
}

export async function exchangeCode(p: { code: string; clientId: string; redirectUri: string; verifier: string }) {
  await initDb()
  const r = await db.execute({ sql: `DELETE FROM mcp_codes WHERE code = ? RETURNING *`, args: [hash(p.code)] })
  const row: DbRow | undefined = r.rows[0]
  if (!row || String(row.expires_at) < new Date().toISOString()) throw new OAuthError('invalid_grant', 'Código inválido ou expirado.')
  if (row.client_id !== p.clientId || row.redirect_uri !== p.redirectUri) throw new OAuthError('invalid_grant', 'Código de outro cliente.')
  if (createHash('sha256').update(p.verifier).digest('base64url') !== row.challenge) throw new OAuthError('invalid_grant', 'PKCE não confere.')
  const client = await getClient(p.clientId)
  return issue(String(row.dashboard_id), p.clientId, clientLabel(client?.name ?? '', p.redirectUri))
}

export async function refreshToken(refresh: string, clientId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT id, dashboard_id, client_id, client_name FROM mcp_tokens WHERE refresh_hash = ?`, args: [hash(refresh)] })
  const row: DbRow | undefined = r.rows[0]
  if (!row || !clientId || row.client_id !== clientId) throw new OAuthError('invalid_grant', 'Conexão revogada. Conecte de novo.')
  return issue(String(row.dashboard_id), String(row.client_id), String(row.client_name), String(row.id))
}

export async function revokeToken(token: string) {
  await initDb()
  await db.execute({ sql: `DELETE FROM mcp_tokens WHERE access_hash = ? OR refresh_hash = ?`, args: [hash(token), hash(token)] })
}

export type McpAuth = { dashboardId: string; tokenId: string; clientName: string; tzOffset: number; currency: string }

export async function bearerAuth(req: NextRequest): Promise<McpAuth | null> {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') || '')
  if (!m) return null
  await initDb()
  const r = await db.execute({
    sql: `SELECT t.id, t.dashboard_id, t.client_name, t.expires_at, d.tz_offset, d.currency FROM mcp_tokens t JOIN dashboards d ON d.id = t.dashboard_id WHERE t.access_hash = ?`,
    args: [hash(m[1])],
  })
  const row: DbRow | undefined = r.rows[0]
  if (!row || String(row.expires_at) < new Date().toISOString()) return null
  void db.execute({ sql: `UPDATE mcp_tokens SET last_used_at = datetime('now') WHERE id = ?`, args: [String(row.id)] }).catch(() => {})
  return { dashboardId: String(row.dashboard_id), tokenId: String(row.id), clientName: String(row.client_name), tzOffset: Number(row.tz_offset ?? -3), currency: String(row.currency || 'BRL') }
}
