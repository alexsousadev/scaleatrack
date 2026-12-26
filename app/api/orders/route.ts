import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { dashboardExists, db, initDb } from '@/lib/db'
import { createManualOrder } from '@/lib/orders/manual-order'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, currency } = await readContext(req)
    await initDb()
    const status = req.nextUrl.searchParams.get('status')
    const origin = req.nextUrl.searchParams.get('origin')
    const product = req.nextUrl.searchParams.get('product')
    const platform = req.nextUrl.searchParams.get('platform')
    const campaign = req.nextUrl.searchParams.get('campaign')
    const rawLimit = Number(req.nextUrl.searchParams.get('limit'))
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 500) : 100

    const args: any[] = [dashboardId, range.fromUtc, range.toUtc]
    let sql = `SELECT o.id, COALESCE(NULLIF(o.integration_name, ''), o.platform) AS platform, o.platform AS platform_code, o.external_id, o.status, o.payment_method,
                      o.customer_name, o.customer_email, o.customer_phone, o.customer_country, o.customer_ip,
                      o.gross_cents, o.net_cents, o.gateway_fee_cents, o.tax_cents, o.cost_cents, o.original_currency, o.original_net_cents,
                      o.src, o.sck, o.utm_source, o.utm_medium, o.utm_campaign, o.utm_content, o.utm_term,
                      o.traffic_source, o.account_id, o.campaign_id, o.adset_id, o.ad_id, o.manual_link IS NOT NULL AS manual,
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
    const search = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 100)
    if (search) {
      const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`
      sql += ` AND (o.customer_name LIKE ? ESCAPE '\\' OR o.customer_email LIKE ? ESCAPE '\\' OR o.customer_phone LIKE ? ESCAPE '\\' OR o.external_id LIKE ? ESCAPE '\\')`
      args.push(like, like, like, like)
    }
    sql += ` ORDER BY o.created_at DESC LIMIT ?`
    args.push(limit)

    const ordersQuery = db.execute({ sql, args })

    const facetsQuery = db.execute({
      sql: `SELECT 'product' AS kind, i.product_name AS value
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
             GROUP BY COALESCE(o.traffic_source, o.utm_source, 'organic')`,
      args: [
        dashboardId, range.fromUtc, range.toUtc,
        dashboardId, range.fromUtc, range.toUtc,
        dashboardId, range.fromUtc, range.toUtc,
        dashboardId, range.fromUtc, range.toUtc,
      ],
    })
    const [r, facets, resolver] = await Promise.all([ordersQuery, facetsQuery, offerResolver(dashboardId)])
    const options = { products: [] as string[], platforms: [] as string[], campaigns: [] as string[], origins: [] as string[] }
    for (const f of facets.rows as any[]) {
      if (!f.value) continue
      if (f.kind === 'product') options.products.push(String(f.value))
      if (f.kind === 'platform') options.platforms.push(String(f.value))
      if (f.kind === 'campaign') options.campaigns.push(String(f.value))
      if (f.kind === 'origin') options.origins.push(String(f.value))
    }

    return NextResponse.json({ currency, orders: (r.rows as any[]).map((o) => {
      const name = resolver.ofOrder(o.main_product, o.campaign_id)
      // So oferta cadastrada conta; sem ela, a tela oferece vincular.
      return { ...o, offer: resolver.idOf(name) ? name : null }
    }), options })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => null)
    const dashboardId = String(body?.dashboardId || '').trim()
    if (!dashboardId || !(await dashboardExists(dashboardId))) {
      return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
    }
    const result = await createManualOrder(dashboardId, body)
    return NextResponse.json(result)
  } catch (e: any) {
    const msg = String(e?.message || '')
    if (/Informe |valor maior|não pertence à campanha/.test(msg)) return NextResponse.json({ error: msg }, { status: 400 })
    return errorResponse(e)
  }
}
