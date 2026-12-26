import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Gasto, lucro e ROAS por pais; reembolso, chargeback e recusa por anuncio, pais e meio de pagamento. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, filters } = await readContext(req)
    const accounts = filters.adAccountIds ?? []
    const accountSql = accounts.length ? ` AND account_id IN (${accounts.map(() => '?').join(',')})` : ''
    const base = [dashboardId, range.fromUtc, range.toUtc, ...accounts]
    const country = `UPPER(COALESCE(NULLIF(customer_country, ''), '')) AS country`
    const [spend, sold, byAd, byCountry, byMethod] = await Promise.all([
      db.execute({
        sql: `SELECT country, SUM(spend_cents) AS spend FROM ad_country WHERE dashboard_id = ? AND date BETWEEN ? AND ?${accounts.length ? ` AND ad_account_id IN (${accounts.map(() => '?').join(',')})` : ''} GROUP BY country`,
        args: [dashboardId, range.fromLocal, range.toLocal, ...accounts],
      }),
      db.execute({
        sql: `SELECT ${country}, SUM(parent_id IS NULL) AS sales, SUM(net_cents) AS revenue, SUM(cost_cents + tax_cents) AS cost
              FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND status = 'paid'${accountSql} GROUP BY 1`,
        args: base,
      }),
      db.execute({
        sql: `SELECT o.ad_id, COALESCE((SELECT name FROM ad_objects a WHERE a.dashboard_id = o.dashboard_id AND a.level = 'ad' AND a.object_id = o.ad_id LIMIT 1), o.ad_id) AS name,
                     SUM(o.status IN ('paid', 'refunded', 'chargedback')) AS sales, SUM(o.status = 'refunded') AS refunded, SUM(o.status = 'chargedback') AS chargedback
              FROM orders o WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ? AND o.ad_id IS NOT NULL AND o.parent_id IS NULL${accountSql.replace('account_id', 'o.account_id')}
              GROUP BY o.ad_id HAVING sales >= 3 ORDER BY (refunded + chargedback) * 1.0 / sales DESC LIMIT 30`,
        args: base,
      }),
      group('customer_country', `UPPER(COALESCE(NULLIF(customer_country, ''), ''))`, accountSql, base),
      group('payment_method', `LOWER(COALESCE(NULLIF(payment_method, ''), 'outro'))`, accountSql, base),
    ])
    const spendBy = new Map((spend.rows as any[]).map((r) => [String(r.country).toUpperCase(), Number(r.spend)]))
    const soldBy = new Map((sold.rows as any[]).map((r) => [String(r.country), r]))
    const codes = new Set([...spendBy.keys(), ...soldBy.keys()])
    const countries = [...codes].map((code) => {
      const s: any = soldBy.get(code)
      const spendCents = spendBy.get(code) ?? 0, revenue = Number(s?.revenue ?? 0)
      return { country: code, spend: spendCents, revenue, sales: Number(s?.sales ?? 0), profit: revenue - Number(s?.cost ?? 0) - spendCents, roas: spendCents > 0 ? revenue / spendCents : null }
    }).filter((c) => c.country && (c.spend > 0 || c.sales > 0)).sort((a, b) => b.spend - a.spend || b.revenue - a.revenue)
    return NextResponse.json({
      countries, hasSpend: spendBy.size > 0,
      ads: (byAd.rows as any[]).map((r) => ({ id: String(r.ad_id), name: String(r.name), sales: Number(r.sales), refunded: Number(r.refunded), chargedback: Number(r.chargedback) })),
      byCountry: byCountry.rows, byMethod: byMethod.rows,
    })
  } catch (e) {
    return errorResponse(e)
  }
}

function group(_: string, key: string, accountSql: string, args: unknown[]) {
  return db.execute({
    sql: `SELECT ${key} AS key, SUM(status IN ('paid', 'refunded', 'chargedback')) AS sales, SUM(status = 'refunded') AS refunded,
                 SUM(status = 'chargedback') AS chargedback, SUM(status = 'refused') AS refused, COUNT(*) AS total
          FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND status IN ('paid', 'refunded', 'chargedback', 'refused') AND parent_id IS NULL${accountSql}
          GROUP BY 1 HAVING total >= 2 ORDER BY total DESC LIMIT 15`,
    args: args as any[],
  })
}
