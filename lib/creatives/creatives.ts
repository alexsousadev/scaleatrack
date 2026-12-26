import { assistedSales } from '../audience'
import { db, initDb } from '../db'
import { buildRange, getAdObjects, type Filters, type Range } from '../metrics'
import { offerScope } from '../offers/offers'

export const shiftDay = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10)

/** Gasto e venda por dia de cada anuncio, no fuso da operacao. */
export async function adDays(dashboardId: string, range: Range, tzOffset: number, adIds?: string[]) {
  await initDb()
  const ids = adIds ? [JSON.stringify(adIds)] : []
  const only = adIds ? ` AND ad_id IN (SELECT value FROM json_each(?))` : ''
  const [spend, sales] = await Promise.all([
    db.execute({ sql: `SELECT ad_id, date, SUM(spend_cents) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ?${only} GROUP BY ad_id, date`, args: [dashboardId, range.fromLocal, range.toLocal, ...ids] }),
    db.execute({
      sql: `SELECT ad_id, date(created_at, ?) AS date, SUM(net_cents) AS revenue, SUM(cost_cents + tax_cents) AS cost, SUM(parent_id IS NULL) AS sales
            FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND status = 'paid' AND ad_id IS NOT NULL${only} GROUP BY ad_id, 2`,
      args: [`${tzOffset} hours`, dashboardId, range.fromUtc, range.toUtc, ...ids],
    }),
  ])
  const out = new Map<string, Map<string, { spend: number; revenue: number; cost: number; sales: number }>>()
  const cell = (ad: string, date: string) => {
    const days = out.get(ad) ?? new Map()
    out.set(ad, days)
    const row = days.get(date) ?? { spend: 0, revenue: 0, cost: 0, sales: 0 }
    days.set(date, row)
    return row
  }
  for (const r of spend.rows as any[]) cell(String(r.ad_id), String(r.date)).spend += Number(r.spend || 0)
  for (const r of sales.rows as any[]) {
    const row = cell(String(r.ad_id), String(r.date))
    row.revenue += Number(r.revenue || 0); row.cost += Number(r.cost || 0); row.sales += Number(r.sales || 0)
  }
  return out
}

export async function getCreatives(dashboardId: string, range: Range, tzOffset: number, filters: Filters, offer?: string | null) {
  // Periodo anterior com a mesma quantidade de dias.
  const length = Math.round((Date.parse(range.toLocal) - Date.parse(range.fromLocal)) / 864e5) + 1
  const before = buildRange(shiftDay(range.fromLocal, -length), shiftDay(range.fromLocal, -1), tzOffset)
  const load = async (r: Range) => getAdObjects(dashboardId, 'ad', r, { ...filters, ...(offer ? await offerScope(dashboardId, r, offer) : {}) })
  const [ads, previous, names, media, days, assisted] = await Promise.all([
    load(range), load(before),
    db.execute({ sql: `SELECT object_id, name FROM ad_objects WHERE dashboard_id = ? AND level IN ('campaign', 'adset')`, args: [dashboardId] }),
    db.execute({ sql: `SELECT m.*, o.creative_id AS current_creative FROM ad_media m LEFT JOIN ad_objects o ON o.dashboard_id = m.dashboard_id AND o.level = 'ad' AND o.object_id = m.ad_id WHERE m.dashboard_id = ?`, args: [dashboardId] }),
    length > 1 ? adDays(dashboardId, range, tzOffset) : null,
    assistedSales(dashboardId, range, 'ad'),
  ])
  const nameOf = new Map((names.rows as any[]).map((r) => [String(r.object_id), String(r.name)]))
  const mediaOf = new Map((media.rows as any[]).map((r) => [String(r.ad_id), r]))
  const soon = Date.now() / 1000 + 3600
  const moved = (a: any) => a.spend > 0 || a.totalOrders > 0
  const slim = (a: any) => ({
    id: a.id, campaignId: a.campaignId, adsetId: a.adsetId, spend: a.spend, revenue: a.revenue, cost: a.cost, sales: a.approvedOrders, pending: a.pendingOrders, refused: a.refusedOrders,
    impressions: a.impressions, reach: a.reach, assisted: assisted.get(a.id) ?? 0, clicks: a.clicks, ic: a.ic, video3s: a.video3s, thruplays: a.thruplays,
  })
  return {
    length,
    ads: ads.filter(moved).map((a) => {
      const m = mediaOf.get(a.id)
      const series = days?.get(a.id)
      return {
        ...slim(a), name: a.name.startsWith('(ad ') ? `Anúncio não encontrado ${a.id}` : a.name, status: a.status,
        campaign: nameOf.get(a.campaignId) ?? null, adset: nameOf.get(a.adsetId) ?? null,
        media: m ? { kind: m.kind, key: m.media_key, image: m.image, title: m.title, body: m.body } : null,
        stale: !m || Number(m.expires_at) < soon || (m.current_creative != null && m.creative_id != null && m.creative_id !== m.current_creative),
        days: days ? Array.from({ length }, (_, i) => { const d = series?.get(shiftDay(range.fromLocal, i)); return d ? d.revenue - d.cost - d.spend : 0 }) : null,
      }
    }),
    previous: previous.filter(moved).map(slim),
  }
}
