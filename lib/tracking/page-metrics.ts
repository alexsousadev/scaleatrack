import { db, initDb } from '../db'
import { typedRows } from '../db/query'
import { splitNameId } from './utm'
import type { Range } from '../metrics'

const pctile = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null)
const sortNums = (a: number[]) => a.sort((x, y) => x - y)

/** LCP por aparelho, scroll, tempo e saida rapida por anuncio, medidos pelo t.js. */
export async function getPageMetrics(dashboardId: string, range: Range, offerId?: string | null) {
  await initDb()
  const res = await db.execute({
    sql: `SELECT utm_content, device, lcp_ms, max_scroll, time_ms FROM page_metrics
          WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? ${offerId ? 'AND offer_id = ?' : ''} LIMIT 50000`,
    args: offerId ? [dashboardId, range.fromUtc, range.toUtc, offerId] : [dashboardId, range.fromUtc, range.toUtc],
  })
  const rows = typedRows<{ utm_content: string | null; device: string | null; lcp_ms: number | null; max_scroll: number | null; time_ms: number | null }>(res)
  const devices = ['mobile', 'desktop'].map((device) => {
    const mine = rows.filter((r) => r.device === device)
    const lcp = sortNums(mine.filter((r) => r.lcp_ms != null).map((r) => Number(r.lcp_ms)))
    return {
      device, views: mine.length, lcpSamples: lcp.length, p50: pctile(lcp, 0.5), p75: pctile(lcp, 0.75),
      slow: lcp.length ? lcp.filter((v) => v > 4000).length / lcp.length : null,
    }
  })
  const scrolled = rows.filter((r) => r.max_scroll != null)
  const scroll = [25, 50, 75, 100].map((at) => ({ at, share: scrolled.length ? scrolled.filter((r) => Number(r.max_scroll) >= at).length / scrolled.length : null }))
  const times = sortNums(rows.filter((r) => r.time_ms != null).map((r) => Number(r.time_ms)))

  const byAd = new Map<string, { views: number; quick: number }>()
  for (const r of rows) {
    if (!r.utm_content || r.time_ms == null) continue
    const a = byAd.get(r.utm_content) || { views: 0, quick: 0 }
    a.views++
    if (Number(r.time_ms) < 3000 && Number(r.max_scroll || 0) < 5) a.quick++
    byAd.set(r.utm_content, a)
  }
  const ads = [...byAd].filter(([, a]) => a.views >= 10)
    .map(([k, a]) => ({ name: splitNameId(k).name || k, views: a.views, quickExit: a.quick / a.views }))
    .sort((x, y) => y.quickExit - x.quickExit).slice(0, 15)

  return { total: rows.length, devices, scroll, medianTimeMs: pctile(times, 0.5), ads }
}
