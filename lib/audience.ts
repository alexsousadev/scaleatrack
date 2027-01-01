import { db, initDb } from './db'
import { typedRows } from './db/query'
import { parseUserAgent } from './tracking/device'
import type { Range } from './metrics'
import { offerIds, offerOfProduct, type Offer } from './offers/offer-config'
import { splitNameId } from './tracking/utm'

const n = (v: unknown) => Number(v || 0)

/** Pedidos principais da oferta (ou de todas). null = oferta sem nenhum produto reconhecido. */
async function orderScope(dashboardId: string, offer: Offer | null) {
  if (!offer) return { sql: '', args: [] as any[] }
  const names = await db.execute({ sql: `SELECT DISTINCT product_name FROM order_items WHERE dashboard_id = ? AND is_bump = 0`, args: [dashboardId] })
  const products = names.rows.map((r) => String(r.product_name)).filter((p) => offerOfProduct([offer], p))
  if (!products.length) return null
  return { sql: ` AND EXISTS (SELECT 1 FROM order_items m WHERE m.order_id = o.id AND m.is_bump = 0 AND m.product_name IN (SELECT value FROM json_each(?)))`, args: [JSON.stringify(products)] }
}

const BUCKETS = [['0-15min', '0 a 15 min'], ['15min-1h', '15 min a 1 h'], ['1h-24h', '1 a 24 h'], ['24h+', 'Mais de 24 h']] as const

/** Dispositivo, parcelamento, Pix por hora e tempo ate a compra. Sem oferta, vale para a operacao toda. */
export async function audienceInsights(dashboardId: string, range: Range, tzOffset: number, offer: Offer | null) {
  await initDb()
  const scope = await orderScope(dashboardId, offer)
  const visitScope = offer ? ` AND offer_id IN (SELECT value FROM json_each(?))` : ''
  const visitArgs = offer ? [JSON.stringify(offerIds(offer))] : []
  const main = `o.dashboard_id = ? AND o.parent_id IS NULL AND o.created_at BETWEEN ? AND ?`
  const base = [dashboardId, range.fromUtc, range.toUtc]
  const empty = { devices: [], installments: [], pix: { generated: 0, paid: 0, hours: [] as any[] }, timeToPurchase: BUCKETS.map(([id, label]) => ({ id, label, sales: 0 })) }

  const [devices, installments, pix, ttp] = await Promise.all([
    db.execute({
      sql: `WITH first AS (
              SELECT visitor_id, user_agent FROM (
                SELECT visitor_id, user_agent, ROW_NUMBER() OVER (PARTITION BY visitor_id ORDER BY created_at) AS rn
                FROM visits WHERE dashboard_id = ? AND created_at BETWEEN ? AND ?${visitScope}) WHERE rn = 1)
            SELECT user_agent, COUNT(*) AS visitors,
              SUM(EXISTS (SELECT 1 FROM events e WHERE e.dashboard_id = ? AND e.visitor_id = first.visitor_id AND e.type = 'initiate_checkout' AND e.created_at BETWEEN ? AND ?)) AS ic,
              SUM(EXISTS (SELECT 1 FROM orders o WHERE o.dashboard_id = ? AND o.visitor_id = first.visitor_id AND o.parent_id IS NULL AND o.status = 'paid' AND o.created_at BETWEEN ? AND ?)) AS sales
            FROM first GROUP BY user_agent`,
      args: [...base, ...visitArgs, ...base, ...base],
    }),
    scope ? db.execute({
      sql: `SELECT COALESCE(o.installments, 1) AS parcels, COUNT(*) AS sales, SUM(o.gross_cents) AS gross FROM orders o
            WHERE ${main} AND o.status = 'paid' AND o.payment_method = 'credit_card'${scope.sql} GROUP BY 1 ORDER BY 1`,
      args: [...base, ...scope.args],
    }) : null,
    scope ? db.execute({
      sql: `SELECT CAST(strftime('%H', o.created_at, ?) AS INTEGER) AS hour, COUNT(*) AS generated, SUM(o.status = 'paid') AS paid FROM orders o
            WHERE ${main} AND o.payment_method = 'pix' AND o.status IN ('paid', 'waiting_payment', 'refunded', 'chargedback')${scope.sql} GROUP BY 1`,
      args: [`${tzOffset} hours`, ...base, ...scope.args],
    }) : null,
    scope ? db.execute({
      sql: `SELECT CASE WHEN mins < 15 THEN 0 WHEN mins < 60 THEN 1 WHEN mins < 1440 THEN 2 ELSE 3 END AS bucket, COUNT(*) AS sales FROM (
              SELECT (julianday(o.created_at) - julianday((SELECT MIN(v.created_at) FROM visits v WHERE v.dashboard_id = o.dashboard_id AND v.visitor_id = o.visitor_id))) * 1440 AS mins
              FROM orders o WHERE ${main} AND o.status = 'paid' AND o.visitor_id IS NOT NULL${scope.sql}) WHERE mins IS NOT NULL GROUP BY 1`,
      args: [...base, ...scope.args],
    }) : null,
  ])
  if (!scope) return { ...empty, devices: groupDevices(devices.rows) }

  const parcels = (installments!.rows).map((r) => ({ parcels: n(r.parcels), sales: n(r.sales), gross: n(r.gross) }))
  const total = parcels.reduce((s, p) => s + p.sales, 0)
  const hours = Array.from({ length: 24 }, (_, h) => {
    const r = (pix!.rows).find((x) => n(x.hour) === h)
    return { hour: h, generated: n(r?.generated), paid: n(r?.paid) }
  })
  const bucket = new Map((ttp!.rows).map((r) => [n(r.bucket), n(r.sales)]))
  return {
    devices: groupDevices(devices.rows),
    installments: parcels.map((p) => ({ ...p, share: total ? p.sales / total : 0 })),
    pix: { generated: hours.reduce((s, h) => s + h.generated, 0), paid: hours.reduce((s, h) => s + h.paid, 0), hours },
    timeToPurchase: BUCKETS.map(([id, label], i) => ({ id, label, sales: bucket.get(i) ?? 0 })),
  }
}

function groupDevices(rows: any[]) {
  const groups = new Map<string, { os: string; browser: string; visitors: number; ic: number; sales: number }>()
  for (const r of rows) {
    const d = parseUserAgent(r.user_agent)
    const key = `${d.os}|${d.browser}`
    const g = groups.get(key) ?? { ...d, visitors: 0, ic: 0, sales: 0 }
    g.visitors += n(r.visitors); g.ic += n(r.ic); g.sales += n(r.sales)
    groups.set(key, g)
  }
  return [...groups.values()].map((g) => ({ ...g, icRate: g.visitors ? g.ic / g.visitors : 0, conversion: g.visitors ? g.sales / g.visitors : 0 })).sort((a, b) => b.visitors - a.visitors)
}

/** Vendas assistidas: o primeiro toque com campanha/anuncio foi deste objeto, mas a venda foi creditada a outro. */
export async function assistedSales(dashboardId: string, range: Range, level: 'campaign' | 'adset' | 'ad') {
  await initDb()
  const r = await db.execute({
    sql: `SELECT o.campaign_id, o.adset_id, o.ad_id, v.utm_campaign, v.utm_medium, v.utm_content
          FROM orders o JOIN visits v ON v.id = (
            SELECT v2.id FROM visits v2 WHERE v2.dashboard_id = o.dashboard_id AND v2.visitor_id = o.visitor_id AND v2.created_at <= o.created_at
              AND (v2.utm_campaign LIKE '%|%' OR v2.utm_content LIKE '%|%') ORDER BY v2.created_at LIMIT 1)
          WHERE o.dashboard_id = ? AND o.parent_id IS NULL AND o.status = 'paid' AND o.visitor_id IS NOT NULL AND o.created_at BETWEEN ? AND ?
          LIMIT 20000`,
    args: [dashboardId, range.fromUtc, range.toUtc],
  })
  const out = new Map<string, number>()
  for (const row of typedRows<{ campaign_id: string | null; adset_id: string | null; ad_id: string | null; utm_campaign: string | null; utm_medium: string | null; utm_content: string | null }>(r)) {
    const first = splitNameId({ campaign: row.utm_campaign, adset: row.utm_medium, ad: row.utm_content }[level === 'ad' ? 'ad' : level === 'adset' ? 'adset' : 'campaign'])
    const credited = { campaign: row.campaign_id, adset: row.adset_id, ad: row.ad_id }[level]
    if (first.id && first.id !== credited) out.set(first.id, (out.get(first.id) ?? 0) + 1)
  }
  return out
}
