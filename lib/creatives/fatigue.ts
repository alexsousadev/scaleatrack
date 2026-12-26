import { db, initDb } from '../db'
import { buildRange } from '../metrics'

export type FatigueDay = { spend: number; impressions: number; clicks: number; sales: number; revenue: number }
export type Fatigue = { key: string; name: string; reason: 'ctr' | 'cpa'; detail: string }

const sum = (days: FatigueDay[]) => days.reduce((t, d) => ({ spend: t.spend + d.spend, impressions: t.impressions + d.impressions, clicks: t.clicks + d.clicks, sales: t.sales + d.sales, revenue: t.revenue + d.revenue }), { spend: 0, impressions: 0, clicks: 0, sales: 0, revenue: 0 })
const ctr = (d: FatigueDay) => (d.impressions ? d.clicks / d.impressions : 0)
const cpa = (d: FatigueDay) => (d.sales ? d.spend / d.sales : 0)

/** recent: os 3 ultimos dias fechados, do mais antigo ao mais novo. base: os 7 dias antes deles. */
export function detectFatigue(recent: FatigueDay[], base: FatigueDay[]): { reason: 'ctr' | 'cpa'; detail: string } | null {
  if (recent.length !== 3 || !base.length) return null
  const b = sum(base)
  if (b.spend <= 0 || b.impressions < 3000) return null
  if (recent.some((d) => d.spend <= 0 || d.impressions < 300)) return null
  const bCtr = ctr(b)
  if (!(b.revenue >= b.spend || bCtr >= 0.01)) return null
  const [c3, c2, c1] = recent.map(ctr)
  if (c3 > c2 && c2 > c1 && c1 <= bCtr * 0.8) {
    return { reason: 'ctr', detail: `CTR caiu 3 dias seguidos (${(bCtr * 100).toFixed(2)}% para ${(c1 * 100).toFixed(2)}%)` }
  }
  if (b.sales >= 2 && recent.every((d) => d.sales >= 1)) {
    const [p3, p2, p1] = recent.map(cpa)
    const bCpa = cpa(b)
    if (p3 < p2 && p2 < p1 && p1 >= bCpa * 1.3) {
      return { reason: 'cpa', detail: `CPA subiu 3 dias seguidos (+${Math.round((p1 / bCpa - 1) * 100)}% sobre a media)` }
    }
  }
  return null
}

/** Criativos (mesma midia = um criativo) com sinal de fadiga, no fuso da operacao. */
export async function getFatigue(dashboardId: string, tzOffset: number): Promise<Fatigue[]> {
  await initDb()
  const today = new Date(Date.now() + tzOffset * 3600 * 1000).toISOString().slice(0, 10)
  const shift = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
  const from = shift(-10), to = shift(-1)
  const range = buildRange(from, to, tzOffset)
  const [spend, sales] = await Promise.all([
    db.execute({
      sql: `SELECT COALESCE(m.media_key, i.ad_id) AS k, i.date AS d, MAX(o.name) AS name, SUM(i.spend_cents) AS spend, SUM(i.impressions) AS impressions, SUM(i.link_clicks) AS clicks
            FROM ad_insights i
            LEFT JOIN ad_media m ON m.dashboard_id = i.dashboard_id AND m.ad_id = i.ad_id
            LEFT JOIN ad_objects o ON o.dashboard_id = i.dashboard_id AND o.level = 'ad' AND o.object_id = i.ad_id
            WHERE i.dashboard_id = ? AND i.date BETWEEN ? AND ? GROUP BY k, d`,
      args: [dashboardId, from, to],
    }),
    db.execute({
      sql: `SELECT COALESCE(m.media_key, o.ad_id) AS k, date(o.created_at, ?) AS d, SUM(o.parent_id IS NULL) AS sales, SUM(o.net_cents) AS revenue
            FROM orders o LEFT JOIN ad_media m ON m.dashboard_id = o.dashboard_id AND m.ad_id = o.ad_id
            WHERE o.dashboard_id = ? AND o.status = 'paid' AND o.ad_id IS NOT NULL AND o.created_at BETWEEN ? AND ? GROUP BY k, d`,
      args: [`${tzOffset} hours`, dashboardId, range.fromUtc, range.toUtc],
    }),
  ])
  const byKey = new Map<string, { name: string; days: Map<string, FatigueDay> }>()
  const cell = (k: string, d: string) => {
    const row = byKey.get(k) ?? { name: '', days: new Map() }
    byKey.set(k, row)
    const day = row.days.get(d) ?? { spend: 0, impressions: 0, clicks: 0, sales: 0, revenue: 0 }
    row.days.set(d, day)
    return { row, day }
  }
  for (const r of spend.rows as any[]) {
    const { row, day } = cell(String(r.k), String(r.d))
    if (!row.name && r.name) row.name = String(r.name)
    day.spend += Number(r.spend || 0); day.impressions += Number(r.impressions || 0); day.clicks += Number(r.clicks || 0)
  }
  for (const r of sales.rows as any[]) {
    if (!byKey.has(String(r.k))) continue
    const { day } = cell(String(r.k), String(r.d))
    day.sales += Number(r.sales || 0); day.revenue += Number(r.revenue || 0)
  }
  const empty = (): FatigueDay => ({ spend: 0, impressions: 0, clicks: 0, sales: 0, revenue: 0 })
  const out: Fatigue[] = []
  for (const [key, { name, days }] of byKey) {
    const at = (n: number) => days.get(shift(n)) ?? empty()
    const hit = detectFatigue([at(-3), at(-2), at(-1)], [-10, -9, -8, -7, -6, -5, -4].map(at))
    if (hit) out.push({ key, name: name || key, ...hit })
  }
  return out
}
