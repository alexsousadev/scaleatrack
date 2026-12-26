import { queryOne, queryRows, run } from '../db/query'
import type { Args } from '../db/query'
import { invalidateSummaries } from '../summary-cache'

export type OrderListFilters = { status?: string | null; origin?: string | null; platform?: string | null; campaign?: string | null; product?: string | null; search?: string; limit: number }

export type OrderListRow = {
  id: string; platform: string; platform_code: string; external_id: string; status: string; payment_method: string | null
  customer_name: string | null; customer_email: string | null; customer_phone: string | null; customer_country: string | null; customer_ip: string | null
  gross_cents: number; net_cents: number; gateway_fee_cents: number; tax_cents: number; cost_cents: number
  original_currency: string | null; original_net_cents: number | null
  src: string | null; sck: string | null; utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null
  traffic_source: string | null; organic_channel: string | null; account_id: string | null; campaign_id: string | null; adset_id: string | null; ad_id: string | null; manual: number
  campaign_name: string | null; adset_name: string | null; ad_name: string | null; main_product: string | null
  visitor_id: string | null; fbp: string | null; fbc: string | null; created_at: string; approved_at: string | null; refunded_at: string | null
  products: string | null; bumps: number | null; bump_only: number | null
  capi_status: string | null; capi_error: string | null; ic_capi_status: string | null; ic_capi_error: string | null; has_ic_event: number
  prior_refunds: number; recovery_sent: string | null
}

export function listOrders(dashboardId: string, fromUtc: string, toUtc: string, f: OrderListFilters) {
  const args: Args = [dashboardId, fromUtc, toUtc]
  let sql = `SELECT o.id, COALESCE(NULLIF(o.integration_name, ''), o.platform) AS platform, o.platform AS platform_code, o.external_id, o.status, o.payment_method,
                    o.customer_name, o.customer_email, o.customer_phone, o.customer_country, o.customer_ip,
                    o.gross_cents, o.net_cents, o.gateway_fee_cents, o.tax_cents, o.cost_cents, o.original_currency, o.original_net_cents,
                    o.src, o.sck, o.utm_source, o.utm_medium, o.utm_campaign, o.utm_content, o.utm_term,
                    o.traffic_source, o.organic_channel, o.account_id, o.campaign_id, o.adset_id, o.ad_id, o.manual_link IS NOT NULL AS manual,
                    (SELECT name FROM ad_objects c WHERE c.dashboard_id = o.dashboard_id AND c.object_id = o.campaign_id LIMIT 1) AS campaign_name,
                    (SELECT name FROM ad_objects c WHERE c.dashboard_id = o.dashboard_id AND c.object_id = o.adset_id LIMIT 1) AS adset_name,
                    (SELECT name FROM ad_objects c WHERE c.dashboard_id = o.dashboard_id AND c.object_id = o.ad_id LIMIT 1) AS ad_name,
                    (SELECT product_name FROM order_items i WHERE i.order_id = COALESCE(o.parent_id, o.id) ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS main_product,
                    o.visitor_id, o.fbp, o.fbc, o.created_at, o.approved_at, o.refunded_at,
                    (SELECT group_concat(product_name, ' + ') FROM (SELECT DISTINCT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY is_bump)) AS products,
                    (SELECT SUM(CASE WHEN is_bump = 1 THEN 1 ELSE 0 END) FROM order_items i WHERE i.order_id = o.id) AS bumps,
                    (SELECT MIN(is_bump) FROM order_items i WHERE i.order_id = o.id) AS bump_only,
                    (SELECT status FROM capi_queue q
                      WHERE q.dashboard_id = o.dashboard_id
                        AND q.event_name = 'Purchase'
                        AND q.event_id = o.platform || '-' || o.external_id
                      ORDER BY q.created_at DESC LIMIT 1) AS capi_status,
                    (SELECT last_error FROM capi_queue q
                      WHERE q.dashboard_id = o.dashboard_id
                        AND q.event_name = 'Purchase'
                        AND q.event_id = o.platform || '-' || o.external_id
                      ORDER BY q.created_at DESC LIMIT 1) AS capi_error,
                    (SELECT status FROM capi_queue q
                      WHERE q.dashboard_id = o.dashboard_id
                        AND q.event_name = 'InitiateCheckout'
                        AND (q.event_id = o.platform || '-ic-' || o.external_id
                             OR (o.visitor_id IS NOT NULL
                                 AND json_valid(q.payload)
                                 AND json_extract(q.payload, '$.visitorId') = o.visitor_id
                                 AND q.created_at BETWEEN datetime(o.created_at, '-24 hours') AND datetime(o.created_at, '+10 minutes')))
                      ORDER BY (q.status = 'sent') DESC, q.created_at DESC LIMIT 1) AS ic_capi_status,
                    (SELECT last_error FROM capi_queue q
                      WHERE q.dashboard_id = o.dashboard_id
                        AND q.event_name = 'InitiateCheckout'
                        AND q.last_error IS NOT NULL
                        AND (q.event_id = o.platform || '-ic-' || o.external_id
                             OR (o.visitor_id IS NOT NULL
                                 AND json_valid(q.payload)
                                 AND json_extract(q.payload, '$.visitorId') = o.visitor_id
                                 AND q.created_at BETWEEN datetime(o.created_at, '-24 hours') AND datetime(o.created_at, '+10 minutes')))
                      ORDER BY q.created_at DESC LIMIT 1) AS ic_capi_error,
                    EXISTS(SELECT 1 FROM events e
                      WHERE e.dashboard_id = o.dashboard_id
                        AND e.type = 'initiate_checkout'
                        AND (e.event_id = o.platform || '-ic-' || o.external_id
                             OR (o.visitor_id IS NOT NULL
                                 AND e.visitor_id = o.visitor_id
                                 AND e.created_at BETWEEN strftime('%Y-%m-%dT%H:%M:%fZ', o.created_at, '-24 hours') AND strftime('%Y-%m-%dT%H:%M:%fZ', o.created_at, '+10 minutes')))) AS has_ic_event,
                    (SELECT COUNT(*) FROM orders p WHERE p.dashboard_id = o.dashboard_id AND p.id <> o.id AND o.customer_email IS NOT NULL AND o.customer_email <> '' AND lower(p.customer_email) = lower(o.customer_email) AND p.status IN ('refunded', 'chargedback')) AS prior_refunds,
                    (SELECT group_concat(step || '|' || created_at) FROM recovery_emails r WHERE r.order_id = o.id AND r.status = 'sent') AS recovery_sent
             FROM orders o
             WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?`
  const { status, origin, platform, campaign, product, search, limit } = f
  if (status) {
    sql += ` AND o.status = ?`
    args.push(status)
  }
  if (origin) {
    sql += ` AND COALESCE(o.traffic_source, o.utm_source, 'organic') = ?`
    args.push(origin)
  }
  if (platform) {
    sql += ` AND COALESCE(NULLIF(o.integration_name, ''), o.platform) = ?`
    args.push(platform)
  }
  if (campaign) {
    sql += ` AND o.utm_campaign = ?`
    args.push(campaign)
  }
  if (product) {
    sql += ` AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.product_name = ?)`
    args.push(product)
  }
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`
    sql += ` AND (o.customer_name LIKE ? ESCAPE '\\' OR o.customer_email LIKE ? ESCAPE '\\' OR o.customer_phone LIKE ? ESCAPE '\\' OR o.external_id LIKE ? ESCAPE '\\')`
    args.push(like, like, like, like)
  }
  sql += ` ORDER BY o.created_at DESC LIMIT ?`
  args.push(limit)

  return queryRows<OrderListRow>(sql, args)
}

export type OrderFacetRow = { kind: 'product' | 'platform' | 'campaign' | 'origin'; value: string | null }

export function orderFacets(dashboardId: string, fromUtc: string, toUtc: string) {
  const range = [dashboardId, fromUtc, toUtc]
  return queryRows<OrderFacetRow>(`SELECT 'product' AS kind, i.product_name AS value
            FROM orders o JOIN order_items i ON i.order_id = o.id
           WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?
           GROUP BY i.product_name
          UNION ALL
          SELECT 'platform' AS kind, COALESCE(NULLIF(o.integration_name, ''), o.platform) AS value
            FROM orders o
           WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?
           GROUP BY COALESCE(NULLIF(o.integration_name, ''), o.platform)
          UNION ALL
          SELECT 'campaign' AS kind, o.utm_campaign AS value
            FROM orders o
           WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ? AND o.utm_campaign IS NOT NULL
           GROUP BY o.utm_campaign
          UNION ALL
          SELECT 'origin' AS kind, COALESCE(o.traffic_source, o.utm_source, 'organic') AS value
            FROM orders o
           WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?
           GROUP BY COALESCE(o.traffic_source, o.utm_source, 'organic')`, [...range, ...range, ...range, ...range])
}

export function orderMainProduct(dashboardId: string, orderId: string) {
  return queryOne<{ product: string | null }>(
    `SELECT (SELECT product_name FROM order_items i WHERE i.order_id = COALESCE(o.parent_id, o.id) ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product
            FROM orders o WHERE o.id = ? AND o.dashboard_id = ?`,
    [orderId, dashboardId],
  )
}

export type LinkableCampaignRow = { id: string; name: string | null; status: string | null; account: string | null; spend: number }

export function linkableCampaignsForOrder(dashboardId: string, orderId: string) {
  return queryRows<LinkableCampaignRow>(
    `SELECT c.object_id AS id, c.name, c.effective_status AS status, a.name AS account,
                   COALESCE((SELECT SUM(i.spend_cents) FROM ad_insights i WHERE i.dashboard_id = c.dashboard_id AND i.campaign_id = c.object_id
                     AND i.date = (SELECT date(datetime(o.created_at), d.tz_offset || ' hours') FROM orders o JOIN dashboards d ON d.id = o.dashboard_id WHERE o.id = ?)), 0) AS spend
            FROM ad_objects c LEFT JOIN ad_accounts a ON a.dashboard_id = c.dashboard_id AND a.account_id = c.account_id
            WHERE c.dashboard_id = ? AND c.level = 'campaign'`,
    [orderId, dashboardId],
  )
}

export async function orderRaw(id: string, dashboardId: string) {
  const r = await queryOne<{ raw: string | null }>(`SELECT raw FROM orders WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
  return r ? String(r.raw ?? '') : undefined
}

/** Marca a venda (e os order bumps) como ignorada, guardando o status real para desfazer. Devolve as linhas afetadas. */
export async function setOrderIgnored(dashboardId: string, orderId: string, ignore: boolean) {
  const args = [dashboardId, orderId, orderId]
  const r = ignore
    ? await run(`UPDATE orders SET ignored_status = status, status = 'ignored', updated_at = datetime('now') WHERE dashboard_id = ? AND (id = ? OR parent_id = ?) AND status <> 'ignored'`, args)
    : await run(`UPDATE orders SET status = COALESCE(ignored_status, 'paid'), ignored_status = NULL, updated_at = datetime('now') WHERE dashboard_id = ? AND (id = ? OR parent_id = ?) AND status = 'ignored'`, args)
  invalidateSummaries()
  return r.rowsAffected
}

/**
 * Confirma a mao uma venda pendente (o gateway nao avisou o pagamento). Vale tambem para os order bumps pendentes.
 * Aviso atrasado de "aguardando pagamento" nao a rebaixa depois (regra STALE do ingest). Devolve as linhas afetadas.
 */
export async function confirmOrderPaid(dashboardId: string, orderId: string) {
  const r = await run(
    `UPDATE orders SET status = 'paid', approved_at = COALESCE(approved_at, datetime('now')), updated_at = datetime('now')
     WHERE dashboard_id = ? AND (id = ? OR parent_id = ?) AND status = 'waiting_payment'`,
    [dashboardId, orderId, orderId],
  )
  invalidateSummaries()
  return r.rowsAffected
}
