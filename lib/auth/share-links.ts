import { createHash, randomBytes } from 'crypto'
import { typedRows, type DbRow } from '../db/query'
import type { ShareLinkRow } from '../db/types'
import { db, initDb, newId } from '../db'
import { getDre, isMonth, monthRange, type Dre } from '../dre'
import { findOffer } from '../offers/offer-config'
import { offerDetail } from '../offers/offer-detail'
import { asObject } from '../json'

export const SHARE_DAYS = [1, 7, 30] as const
const MAX_ACTIVE = 50
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const validTokenShape = (token: string) => TOKEN.test(token)

export type ShareInput = { kind: 'dre' | 'offer'; month: string; offerId?: string; days: number; hideName?: boolean }

/** Valida e grava. O token so existe aqui, na resposta: no banco fica o hash. */
export async function createShare(dashboardId: string, rawInput: unknown): Promise<{ token: string; id: string; expiresAt: string } | string> {
  const input = asObject(rawInput)
  const kind = input?.kind
  if (kind !== 'dre' && kind !== 'offer') return 'Tipo de link inválido.'
  if (!isMonth(input?.month)) return 'Mês inválido.'
  const days = Number(input?.days)
  if (!(SHARE_DAYS as readonly number[]).includes(days)) return 'Validade inválida (1, 7 ou 30 dias).'
  await initDb()
  let offerId: string | null = null
  if (kind === 'offer') {
    const offer = await findOffer(dashboardId, String(input?.offerId ?? ''))
    if (!offer) return 'Oferta não encontrada.'
    offerId = offer.id
  }
  const now = new Date()
  const active = await db.execute({ sql: `SELECT COUNT(*) AS c FROM share_links WHERE dashboard_id = ? AND revoked = 0 AND expires_at > ?`, args: [dashboardId, now.toISOString()] })
  if (Number((active.rows[0] as DbRow).c) >= MAX_ACTIVE) return 'Muitos links ativos. Revogue algum antes de criar outro.'
  const token = randomBytes(24).toString('base64url')
  const id = newId()
  const expiresAt = new Date(now.getTime() + days * 86400000).toISOString()
  await db.execute({
    sql: `INSERT INTO share_links (id, dashboard_id, token_hash, kind, month, offer_id, hide_name, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    args: [id, dashboardId, hashToken(token), kind, input.month, offerId, input.hideName ? 1 : 0, expiresAt, now.toISOString()],
  })
  return { token, id, expiresAt }
}

export async function listShares(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT s.id, s.kind, s.month, s.offer_id, s.hide_name, s.expires_at, s.revoked, s.views, s.created_at, f.name AS offer_name
          FROM share_links s LEFT JOIN offers f ON f.id = s.offer_id WHERE s.dashboard_id = ? ORDER BY s.created_at DESC LIMIT 50`,
    args: [dashboardId],
  })
  const now = new Date().toISOString()
  return r.rows.map((s) => ({
    id: String(s.id), kind: String(s.kind), month: String(s.month), offerName: s.offer_name ? String(s.offer_name) : null,
    expiresAt: String(s.expires_at), revoked: !!Number(s.revoked), expired: String(s.expires_at) <= now, views: Number(s.views), createdAt: String(s.created_at),
  }))
}

export async function revokeShare(dashboardId: string, id: string) {
  await initDb()
  const r = await db.execute({ sql: `UPDATE share_links SET revoked = 1 WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] })
  return r.rowsAffected > 0
}

/** Numeros do escopo do link e nada mais: sem cliente, e-mail, pedido ou conta de anuncio. */
export type ShareView = { kind: 'dre' | 'offer'; month: string; currency: string; expiresAt: string; dre?: Dre
  offer?: { name: string | null; revenue: number; spend: number; profit: number; sales: number; roas: number | null; campaigns: number; visitors: number; checkouts: number } }

export async function shareView(token: string): Promise<ShareView | null> {
  if (!validTokenShape(token)) return null
  await initDb()
  const r = typedRows<ShareLinkRow>(await db.execute({ sql: `SELECT * FROM share_links WHERE token_hash = ?`, args: [hashToken(token)] }))[0]
  if (!r || Number(r.revoked) || String(r.expires_at) <= new Date().toISOString()) return null
  const d = typedRows<{ currency: string; tz_offset: number | null }>(await db.execute({ sql: `SELECT currency, tz_offset FROM dashboards WHERE id = ?`, args: [r.dashboard_id] }))[0]
  if (!d) return null
  await db.execute({ sql: `UPDATE share_links SET views = views + 1 WHERE id = ?`, args: [r.id] })
  const month = String(r.month), tz = Number(d.tz_offset ?? -3)
  const base = { kind: String(r.kind) as 'dre' | 'offer', month, currency: String(d.currency || 'BRL'), expiresAt: String(r.expires_at) }
  if (base.kind === 'dre') return { ...base, dre: await getDre(String(r.dashboard_id), month, tz) }
  const offer = await findOffer(String(r.dashboard_id), String(r.offer_id))
  if (!offer) return null
  const x = await offerDetail(String(r.dashboard_id), offer, monthRange(month, tz))
  const { revenue, spend, profit, sales, roas, campaigns } = x.result as any
  return { ...base, offer: { name: Number(r.hide_name) ? null : offer.name, revenue, spend, profit, sales, roas, campaigns, visitors: x.visitors, checkouts: x.checkouts } }
}
