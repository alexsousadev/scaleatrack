import { queryRows } from '../db/query'
import type { Args } from '../db/query'

export type OfferPanelScope = { orderIds?: string[] | null; campaignIds?: string[] | null }
type PanelRange = { fromUtc: string; toUtc: string; fromLocal: string; toLocal: string }

export function hourlySpend(dashboardId: string, range: PanelRange, scope: OfferPanelScope) {
  const campaignSql = scope.campaignIds ? ` AND campaign_id IN (SELECT value FROM json_each(?))` : ''
  const args: Args = [dashboardId, range.fromLocal, range.toLocal, ...(scope.campaignIds ? [JSON.stringify(scope.campaignIds)] : [])]
  return queryRows<{ hour: number; spend: number }>(`SELECT hour, SUM(spend_cents) AS spend FROM ad_hourly WHERE dashboard_id = ? AND date BETWEEN ? AND ?${campaignSql} GROUP BY hour`, args)
}

const PRODUCT = `(SELECT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product`

function scopedOrders<T>(dashboardId: string, range: PanelRange, scope: OfferPanelScope, where: string, columns: string, tail: string) {
  const orderSql = scope.orderIds ? ` AND o.id IN (SELECT value FROM json_each(?))` : ''
  const args: Args = [dashboardId, range.fromUtc, range.toUtc, ...(scope.orderIds ? [JSON.stringify(scope.orderIds)] : [])]
  return queryRows<T>(`SELECT ${columns} FROM orders o WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?${orderSql} AND ${where} ${tail}`, args)
}

export function paidByCountry(dashboardId: string, range: PanelRange, scope: OfferPanelScope) {
  return scopedOrders<{ country: string; sales: number; revenue: number }>(dashboardId, range, scope, `o.status = 'paid'`, `UPPER(COALESCE(o.customer_country, '')) AS country, SUM(o.parent_id IS NULL) AS sales, SUM(o.net_cents) AS revenue`, `GROUP BY 1 ORDER BY sales DESC, revenue DESC`)
}

export function openOrders(dashboardId: string, range: PanelRange, scope: OfferPanelScope) {
  return scopedOrders<{ id: string; value: number; created_at: string; method: string | null; customer: string | null; product: string | null }>(dashboardId, range, scope, `o.status = 'waiting_payment'`, `o.id, o.net_cents AS value, o.created_at, o.payment_method AS method, o.customer_name AS customer, ${PRODUCT}`, `ORDER BY o.created_at DESC LIMIT 20`)
}

export function refusedOrders(dashboardId: string, range: PanelRange, scope: OfferPanelScope) {
  return scopedOrders<{ id: string; value: number; original_currency: string | null; original_net_cents: number | null; created_at: string; method: string | null; customer: string | null; source: string; product: string | null; campaign_name: string | null; ad_name: string | null }>(
    dashboardId, range, scope, `o.status = 'refused' AND o.parent_id IS NULL`,
    `o.id, o.net_cents AS value, o.original_currency, o.original_net_cents, o.created_at, o.payment_method AS method, o.customer_name AS customer, COALESCE(NULLIF(o.integration_name, ''), o.platform) AS source, ${PRODUCT}, (SELECT name FROM ad_objects a WHERE a.dashboard_id = o.dashboard_id AND a.level = 'campaign' AND a.object_id = o.campaign_id LIMIT 1) AS campaign_name, (SELECT name FROM ad_objects a WHERE a.dashboard_id = o.dashboard_id AND a.level = 'ad' AND a.object_id = o.ad_id LIMIT 1) AS ad_name`,
    `ORDER BY o.created_at DESC LIMIT 30`,
  )
}

export function unattributedOrders(dashboardId: string, range: PanelRange, scope: OfferPanelScope) {
  return scopedOrders<{ id: string; pending: number; value: number; created_at: string; source: string; product: string | null }>(dashboardId, range, scope, `o.status IN ('paid', 'waiting_payment') AND o.ad_id IS NULL AND o.manual_link IS NULL`, `o.id, o.status = 'waiting_payment' AS pending, o.net_cents AS value, o.created_at, COALESCE(o.integration_name, o.platform) AS source, ${PRODUCT}`, `ORDER BY o.created_at DESC LIMIT 50`)
}

/* ---------- breakdown ---------- */

const inList = (accounts: string[]) => accounts.map(() => '?').join(',')

export function spendByCountry(dashboardId: string, fromLocal: string, toLocal: string, accounts: string[]) {
  return queryRows<{ country: string; spend: number }>(
    `SELECT country, SUM(spend_cents) AS spend FROM ad_country WHERE dashboard_id = ? AND date BETWEEN ? AND ?${accounts.length ? ` AND ad_account_id IN (${inList(accounts)})` : ''} GROUP BY country`,
    [dashboardId, fromLocal, toLocal, ...accounts],
  )
}

const accountFilter = (accounts: string[]) => (accounts.length ? ` AND account_id IN (${inList(accounts)})` : '')

export function paidByOrderCountry(dashboardId: string, fromUtc: string, toUtc: string, accounts: string[]) {
  return queryRows<{ country: string; sales: number; revenue: number; cost: number }>(
    `SELECT UPPER(COALESCE(NULLIF(customer_country, ''), '')) AS country, SUM(parent_id IS NULL) AS sales, SUM(net_cents) AS revenue, SUM(cost_cents + tax_cents) AS cost
            FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND status = 'paid'${accountFilter(accounts)} GROUP BY 1`,
    [dashboardId, fromUtc, toUtc, ...accounts],
  )
}

export function refundRateByAd(dashboardId: string, fromUtc: string, toUtc: string, accounts: string[]) {
  return queryRows<{ ad_id: string; name: string; sales: number; refunded: number; chargedback: number }>(
    `SELECT o.ad_id, COALESCE((SELECT name FROM ad_objects a WHERE a.dashboard_id = o.dashboard_id AND a.level = 'ad' AND a.object_id = o.ad_id LIMIT 1), o.ad_id) AS name,
                   SUM(o.status IN ('paid', 'refunded', 'chargedback')) AS sales, SUM(o.status = 'refunded') AS refunded, SUM(o.status = 'chargedback') AS chargedback
            FROM orders o WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ? AND o.ad_id IS NOT NULL AND o.parent_id IS NULL${accountFilter(accounts).replace('account_id', 'o.account_id')}
            GROUP BY o.ad_id HAVING sales >= 3 ORDER BY (refunded + chargedback) * 1.0 / sales DESC LIMIT 30`,
    [dashboardId, fromUtc, toUtc, ...accounts],
  )
}

export type OrderGroupRow = { key: string; sales: number; refunded: number; chargedback: number; refused: number; total: number }

function groupOrders(keyExpr: string, dashboardId: string, fromUtc: string, toUtc: string, accounts: string[]) {
  return queryRows<OrderGroupRow>(
    `SELECT ${keyExpr} AS key, SUM(status IN ('paid', 'refunded', 'chargedback')) AS sales, SUM(status = 'refunded') AS refunded,
                 SUM(status = 'chargedback') AS chargedback, SUM(status = 'refused') AS refused, COUNT(*) AS total
          FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND status IN ('paid', 'refunded', 'chargedback', 'refused') AND parent_id IS NULL${accountFilter(accounts)}
          GROUP BY 1 HAVING total >= 2 ORDER BY total DESC LIMIT 15`,
    [dashboardId, fromUtc, toUtc, ...accounts],
  )
}

export const ordersByCountry = (d: string, f: string, t: string, a: string[]) => groupOrders(`UPPER(COALESCE(NULLIF(customer_country, ''), ''))`, d, f, t, a)
export const ordersByMethod = (d: string, f: string, t: string, a: string[]) => groupOrders(`LOWER(COALESCE(NULLIF(payment_method, ''), 'outro'))`, d, f, t, a)
