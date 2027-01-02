import { db, initDb, linkBumps, newId } from '../db'
import { errMessage } from '../errors'
import { typedRows, type DbRow } from '../db/query'
import type { VisitRow } from '../db/types'
import { dropMacros, organicChannelOf, parseAdRef, splitNameId, type Utms } from '../tracking/utm'
import { validSlug } from '../organic/organic-links'
import { organicLinkBySlug } from '../repo/organic'
import { fbclidFromFbc } from '../tracking/attribution'
import { normalize, type NormalizedOrder } from './adapters'
import { hashEmail, hashPhone } from '../meta/capi'
import { converter } from '../fx'
import { invalidateSummaries } from '../summary-cache'
import { findExistingOrder, saveAliases } from './order-match'
import { redactPayload } from './redact'

export type MatchedVisit = {
  visitor_id: string; fbp: string | null; fbc: string | null; ip: string | null; user_agent: string | null
  landing_url: string | null; offer_id: string | null
  city: string | null; state: string | null; zip: string | null; country: string | null
}

/**
 * Completa campanha/conjunto/anuncio/conta pela tabela sincronizada da Meta.
 * O nivel de cada id vem do banco: gateways trocam a ordem dos campos.
 */
export async function resolveAdRef(dashboardId: string, utms: Utms, clickIds: NonNullable<NormalizedOrder['clickIds']> = {}) {
  const ref = parseAdRef(utms, clickIds)
  const loose = [splitNameId(utms.src).id, splitNameId(utms.sck).id]
  const ids = [...new Set([ref.adId, ref.adsetId, ref.campaignId, ...loose].filter(Boolean))] as string[]
  let { accountId, campaignId, adsetId, adId } = ref
  if (ids.length) {
    const found = await db.execute({
      sql: `SELECT level, object_id, account_id, campaign_id, adset_id FROM ad_objects
            WHERE dashboard_id = ? AND object_id IN (${ids.map(() => '?').join(',')})`,
      args: [dashboardId, ...ids],
    })
    const rows = typedRows<{ level: string; object_id: string; account_id: string | null; campaign_id: string | null; adset_id: string | null }>(found)
    const at = (level: string) => rows.find((r) => r.level === level)
    const ad = at('ad'), adset = at('adset'), campaign = at('campaign')
    const known = (id: string | null) => rows.some((r) => r.object_id === id)
    // Um id conhecido vale pelo nivel do banco; um desconhecido mantem a posicao em que veio.
    adId = ad?.object_id ?? (known(adId) ? null : adId)
    adsetId = adset?.object_id ?? ad?.adset_id ?? (known(adsetId) ? null : adsetId)
    campaignId = campaign?.object_id ?? ad?.campaign_id ?? adset?.campaign_id ?? (known(campaignId) ? null : campaignId)
    accountId = ad?.account_id ?? adset?.account_id ?? campaign?.account_id ?? accountId
    if (rows.length) ref.trafficSource = 'meta'
  }
  return { ...ref, accountId, campaignId, adsetId, adId }
}

const VISIT_COLUMNS = ['visitor_id', 'src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid', 'fbp', 'fbc', 'ip', 'user_agent', 'landing_url', 'offer_id', 'city', 'state', 'zip', 'country'] as const
export type FoundVisit = Pick<VisitRow, (typeof VISIT_COLUMNS)[number]>

/**
 * Visita que originou a venda: identificador direto primeiro, depois hashes e IP em janelas curtas.
 * Todas as consultas vao em uma viagem so ao banco; vale a primeira da lista de prioridade que achou.
 */
export async function findVisit(dashboardId: string, order: NormalizedOrder): Promise<FoundVisit | null> {
  const orderMs = Date.parse(order.createdAt)
  const safeMs = Number.isFinite(orderMs) ? orderMs : Date.now()
  // Folga de 10 min: o relogio do gateway pode estar atrasado em relacao ao nosso.
  const upper = new Date(safeMs + 600000).toISOString()
  const fbclid = order.clickIds?.fbclid || fbclidFromFbc(order.fbc)
  const lower30d = new Date(safeMs - 30 * 864e5).toISOString()
  const emailHash = order.customerEmail ? hashEmail(order.customerEmail) : null
  const phoneHash = order.customerPhone ? hashPhone(order.customerPhone, order.customerCountry, order.currency) : null

  const best = `ORDER BY (utm_campaign IS NOT NULL OR fbclid IS NOT NULL) DESC, created_at DESC LIMIT 1`
  const select = `SELECT ${VISIT_COLUMNS.join(', ')} FROM visits WHERE dashboard_id = ?`
  const queries: { sql: string; args: (string | null)[] }[] = []
  for (const [column, value] of [['visitor_id', order.visitorId], ['fbclid', fbclid], ['fbp', order.fbp]] as const) {
    if (value) queries.push({ sql: `${select} AND ${column} = ? AND created_at <= ? ${best}`, args: [dashboardId, value, upper] })
  }
  // Fallback por hash SHA-256 de e-mail ou telefone (janela de 30 dias).
  if (emailHash) queries.push({ sql: `${select} AND email_hash = ? AND created_at BETWEEN ? AND ? ${best}`, args: [dashboardId, emailHash, lower30d, upper] })
  if (phoneHash) queries.push({ sql: `${select} AND phone_hash = ? AND created_at BETWEEN ? AND ? ${best}`, args: [dashboardId, phoneHash, lower30d, upper] })
  // Fallback curto por aparelho (IP + UA em 60 min) ou so IP (20 min).
  if (order.customerIp && order.userAgent) {
    queries.push({ sql: `${select} AND ip = ? AND user_agent = ? AND created_at BETWEEN ? AND ? ${best}`, args: [dashboardId, order.customerIp, order.userAgent, new Date(safeMs - 60 * 60e3).toISOString(), upper] })
  }
  if (order.customerIp) {
    queries.push({ sql: `${select} AND ip = ? AND created_at BETWEEN ? AND ? ${best}`, args: [dashboardId, order.customerIp, new Date(safeMs - 20 * 60e3).toISOString(), upper] })
  }
  if (!queries.length) return null

  const results = await db.batch(queries, 'read')
  const hit = results.find((r) => r.rows[0])
  return hit ? typedRows<FoundVisit>(hit)[0] : null
}

/**
 * Passa todos os valores para a moeda da operacao, pela cotacao do dia da venda.
 * Altera o proprio pedido: o aviso e o evento da Meta usam os mesmos numeros do painel.
 */
export async function convertOrder(dashboardId: string, order: NormalizedOrder, fallback?: string | null) {
  const row = typedRows<DbRow>(await db.execute({ sql: `SELECT currency, tz_offset FROM dashboards WHERE id = ?`, args: [dashboardId] }))[0]
  const to = String(row?.currency || 'BRL')
  const from = order.currency || fallback || 'BRL'
  order.currency = to
  if (from === to) return
  const date = new Date(Date.parse(order.createdAt) + Number(row?.tz_offset ?? -3) * 36e5).toISOString().slice(0, 10)
  const convert = await converter(from, to, date, date)
  order.original ??= { currency: from, netCents: order.netCents }
  order.grossCents = convert(order.grossCents, date)
  order.netCents = convert(order.netCents, date)
  if (order.gatewayFeeCents) order.gatewayFeeCents = convert(order.gatewayFeeCents, date)
  for (const item of order.items) if (item.priceCents) item.priceCents = convert(item.priceCents, date)
}

/**
 * Trava: pedido gravado em moeda diferente da operacao apareceria como se fosse real.
 * A cada sincronizacao, refaz os valores pelo aviso original. Nao reenvia nada a Meta.
 */
export async function repairCurrency(dashboardId?: string) {
  const rows = typedRows<{ id: string; dashboard_id: string; net_cents: number; tax_cents: number; raw: string }>(await db.execute({
    sql: `SELECT o.id, o.dashboard_id, o.net_cents, o.tax_cents, o.raw FROM orders o JOIN dashboards d ON d.id = o.dashboard_id
          WHERE o.currency <> d.currency AND json_valid(o.raw)
            -- Hotmart pela URL padrao (api_tokens) grava platform = 'generic': reconhece pelo formato do aviso.
            AND (o.platform = 'hotmart' OR (o.platform = 'generic' AND json_extract(o.raw, '$.data.purchase.transaction') IS NOT NULL))${dashboardId ? ' AND o.dashboard_id = ?' : ''} LIMIT 50`,
    args: dashboardId ? [dashboardId] : [],
  }))
  let fixed = 0
  for (const r of rows) {
    try {
      const order = normalize('hotmart', JSON.parse(r.raw))
      if (!order) continue
      await convertOrder(r.dashboard_id, order)
      const net = Number(r.net_cents)
      const tax = net ? Math.round((Number(r.tax_cents) * order.netCents) / net) : Number(r.tax_cents)
      await db.batch([
        { sql: `UPDATE orders SET currency = ?, gross_cents = ?, net_cents = ?, gateway_fee_cents = ?, tax_cents = ?, original_currency = ?, original_net_cents = ?, updated_at = datetime('now') WHERE id = ?`,
          args: [order.currency ?? 'BRL', order.grossCents, order.netCents, order.gatewayFeeCents ?? 0, tax, order.original?.currency ?? null, order.original?.netCents ?? null, r.id] },
        { sql: `UPDATE order_items SET price_cents = ? WHERE order_id = ?`, args: [order.grossCents, r.id] },
      ], 'write')
      fixed++
    } catch (e) { console.error('Moeda do pedido:', errMessage(e)) }
  }
  if (fixed) invalidateSummaries()
  return fixed
}

/**
 * Aviso atrasado ou fora de ordem nao rebaixa a venda: "aguardando pagamento" depois de paga,
 * ou "paga" depois de reembolsada. Estorno de chargeback ("paga" depois) continua valendo.
 */
const STALE = `((excluded.status = 'waiting_payment' AND orders.status IN ('paid','refunded','chargedback'))
              OR (excluded.status IN ('paid','refused') AND orders.status = 'refunded'))`
const unlessStale = (column: string) => `${column} = CASE WHEN ${STALE} THEN orders.${column} ELSE excluded.${column} END`

/**
 * Grava (ou atualiza) um pedido vindo do webhook, ja resolvendo a atribuicao.
 *
 * Ordem de resolucao das UTMs, da mais confiavel pra menos:
 *   1. o que o gateway mandou no webhook;
 *   2. a visita gravada pelo script (casada pelo rt_vid), quando o gateway
 *      engoliu as UTMs -- e o caso mais comum de venda "nao trackeada";
 *   3. nada: o pedido fica como organico.
 */
export async function ingestOrder(dashboardId: string, platform: string, order: NormalizedOrder, raw: unknown, integration?: { id: string; name: string; currency?: string | null }) {
  await initDb()
  await convertOrder(dashboardId, order, integration?.currency)

  const manual = integration?.id.startsWith('manual:')
  const existing = manual ? null : await findExistingOrder(dashboardId, platform, order)
  if (existing) {
    platform = existing.platform
    order.aliases = [...new Set([order.externalId, ...(order.aliases ?? [])])]
    order.externalId = existing.externalId
  }

  let utms = dropMacros(order.utms || {})
  let clickIds = order.clickIds || {}

  // So a origem ("FB") nao identifica o anuncio: a visita completa o resto.
  const empty = !utms.utm_campaign && !utms.utm_content && !utms.utm_medium && !splitNameId(utms.sck).id && !splitNameId(utms.src).id
  const visit = await findVisit(dashboardId, order)
  const visitorId = order.visitorId ?? visit?.visitor_id ?? null
  if (empty && visit) {
    const row = visit
    const own = utms
    utms = dropMacros({
      src: row.src,
      sck: row.sck,
      utm_source: row.utm_source,
      utm_medium: row.utm_medium,
      utm_campaign: row.utm_campaign,
      utm_content: row.utm_content,
      utm_term: row.utm_term,
    })
    utms.utm_source ??= own.utm_source
    clickIds = { fbclid: row.fbclid, gclid: row.gclid, ttclid: row.ttclid }
  }

  let ref = await resolveAdRef(dashboardId, utms, clickIds)
  // UTM parcial do checkout ("campanha" sem ID, utm_content cortado): a visita casada completa
  // campo a campo e, se identificar melhor o anuncio, vale ela.
  if (!empty && visit && !ref.adId) {
    const row = visit
    const fromVisit = dropMacros({
      src: row.src, sck: row.sck, utm_source: row.utm_source, utm_medium: row.utm_medium,
      utm_campaign: row.utm_campaign, utm_content: row.utm_content, utm_term: row.utm_term,
    })
    const merged: typeof utms = { ...utms }
    for (const k of Object.keys(fromVisit) as (keyof typeof utms)[]) {
      const own = merged[k]
      if (!own || (!splitNameId(own).id && splitNameId(fromVisit[k]).id)) merged[k] = fromVisit[k]
    }
    const mergedClicks = { fbclid: clickIds.fbclid || row.fbclid, gclid: clickIds.gclid || row.gclid, ttclid: clickIds.ttclid || row.ttclid }
    const better = await resolveAdRef(dashboardId, merged, mergedClicks)
    if (better.adId || (better.campaignId && !ref.campaignId)) {
      ref = better
      utms = merged
      clickIds = mergedClicks
    }
  }
  // Link rastreado (utm_content = slug) vale mais que fbclid/ttclid: o Instagram anexa fbclid aos links da bio.
  const slug = utms.utm_content?.trim().toLowerCase()
  const link = validSlug(slug) ? await organicLinkBySlug(slug) : undefined
  const organicLink = link && link.dashboard_id === dashboardId ? link : null
  if (organicLink) ref = { ...ref, trafficSource: 'organic', accountId: null, campaignId: null, adsetId: null, adId: null }
  const organicChannel = organicLink?.channel ?? (ref.trafficSource === 'organic' ? organicChannelOf(utms, clickIds) : null)
  const { accountId, campaignId, adsetId, adId } = ref

  // Custo do produto e imposto cadastrados na aba de custos.
  const productName = order.items[0]?.productName ?? null
  let costCents = 0
  let taxCents = 0
  if (productName) {
    const c = await db.execute({
      sql: `SELECT cost_cents, tax_percent FROM product_costs WHERE dashboard_id = ? AND product_name = ?`,
      args: [dashboardId, productName],
    })
    const row: DbRow | undefined = c.rows[0]
    if (row) {
      costCents = Number(row.cost_cents) || 0
      taxCents = Math.round((order.netCents * (Number(row.tax_percent) || 0)) / 100)
    }
  }

  const orderMs = Date.parse(order.createdAt)
  const fallbackFbc = clickIds.fbclid ? `fb.1.${Number.isFinite(orderMs) ? orderMs : Date.now()}.${clickIds.fbclid}` : null
  const fbc = order.fbc ?? visit?.fbc ?? fallbackFbc

  const id = newId()
  await db.execute({
    sql: `INSERT INTO orders (
            id, dashboard_id, platform, external_id, status, payment_method, installments, is_recurring, sale_type,
            customer_name, customer_email, customer_phone, customer_doc, customer_country, customer_ip,
            currency, gross_cents, net_cents, gateway_fee_cents, tax_cents, cost_cents,
            src, sck, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
            traffic_source, account_id, campaign_id, adset_id, ad_id, visitor_id, fbp, fbc, organic_channel, organic_link_id,
            created_at, approved_at, refunded_at, updated_at, raw, original_currency, original_net_cents
          ) VALUES (?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?, ?,?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?,?, ?,?,?, datetime('now'), ?, ?, ?)
          ON CONFLICT (dashboard_id, platform, external_id) DO UPDATE SET
            -- Ignorada a mao (teste) continua ignorada; o status novo fica guardado para desfazer.
            status = CASE WHEN orders.status = 'ignored' THEN 'ignored' WHEN ${STALE} THEN orders.status ELSE excluded.status END,
            ignored_status = CASE WHEN orders.status = 'ignored' AND NOT (${STALE}) THEN excluded.status ELSE orders.ignored_status END,
            ${unlessStale('currency')},
            payment_method = COALESCE(excluded.payment_method, orders.payment_method),
            ${unlessStale('gross_cents')},
            ${unlessStale('net_cents')},
            ${unlessStale('gateway_fee_cents')},
            ${unlessStale('tax_cents')},
            ${unlessStale('cost_cents')},
            approved_at = COALESCE(orders.approved_at, excluded.approved_at),
            refunded_at = COALESCE(excluded.refunded_at, orders.refunded_at),
            -- so preenche atribuicao se ainda estiver vazia: o primeiro webhook
            -- (pix gerado) costuma trazer as UTMs, o de aprovacao nem sempre.
            src          = COALESCE(orders.src, excluded.src),
            sck          = COALESCE(orders.sck, excluded.sck),
            utm_source   = COALESCE(orders.utm_source, excluded.utm_source),
            utm_medium   = COALESCE(orders.utm_medium, excluded.utm_medium),
            utm_campaign = COALESCE(orders.utm_campaign, excluded.utm_campaign),
            utm_content  = COALESCE(orders.utm_content, excluded.utm_content),
            utm_term     = COALESCE(orders.utm_term, excluded.utm_term),
            traffic_source = COALESCE(NULLIF(orders.traffic_source, 'organic'), excluded.traffic_source),
            organic_channel = COALESCE(orders.organic_channel, excluded.organic_channel),
            organic_link_id = COALESCE(orders.organic_link_id, excluded.organic_link_id),
            account_id   = COALESCE(orders.account_id, excluded.account_id),
            campaign_id  = COALESCE(orders.campaign_id, excluded.campaign_id),
            adset_id     = COALESCE(orders.adset_id, excluded.adset_id),
            ad_id        = COALESCE(orders.ad_id, excluded.ad_id),
            visitor_id   = COALESCE(orders.visitor_id, excluded.visitor_id),
            fbp          = COALESCE(orders.fbp, excluded.fbp),
            fbc          = COALESCE(orders.fbc, excluded.fbc),
            updated_at   = datetime('now'),
            ${unlessStale('original_currency')},
            ${unlessStale('original_net_cents')},
            ${unlessStale('raw')}`,
    args: [
      id, dashboardId, platform, order.externalId, order.status, order.paymentMethod ?? null, order.installments ?? null,
      order.isRecurring ? 1 : 0, order.saleType ?? 'producer',
      order.customerName ?? null, order.customerEmail ?? null, order.customerPhone ?? null, order.customerDoc ?? null,
      order.customerCountry ?? null, order.customerIp ?? null,
      order.currency ?? 'BRL', order.grossCents, order.netCents, order.gatewayFeeCents ?? 0, taxCents, costCents,
      utms.src ?? null, utms.sck ?? null, utms.utm_source ?? null, utms.utm_medium ?? null,
      utms.utm_campaign ?? null, utms.utm_content ?? null, utms.utm_term ?? null,
      ref.trafficSource, accountId, campaignId, adsetId, adId, visitorId, order.fbp ?? visit?.fbp ?? null, fbc, organicChannel, organicLink?.id ?? null,
      order.createdAt, order.approvedAt ?? null, order.refundedAt ?? null,
      JSON.stringify(redactPayload(raw)).slice(0, 20000), order.original?.currency ?? null, order.original?.netCents ?? null,
    ],
  })

  // Pega o id real (pode ser um update de pedido que ja existia).
  const found = await db.execute({
    sql: `SELECT id, status FROM orders WHERE dashboard_id = ? AND platform = ? AND external_id = ?`,
    args: [dashboardId, platform, order.externalId],
  })
  invalidateSummaries()
  await saveAliases(dashboardId, platform, order.externalId, order).catch((e) => console.error('Ids do pedido:', errMessage(e)))
  const orderId = String((found.rows[0] as DbRow).id)
  if (integration) {
    await db.execute({
      sql: `UPDATE orders SET integration_id = ?, integration_name = ? WHERE id = ?`,
      args: [integration.id, integration.name, orderId],
    })
  }

  const stale = (found.rows[0] as DbRow).status !== order.status
  // Tudo de uma vez: dois avisos da mesma venda ao mesmo tempo gravavam os itens em dobro.
  if (!stale) await db.batch([
    { sql: `DELETE FROM order_items WHERE order_id = ?`, args: [orderId] },
    ...order.items.map((item) => ({
      sql: `INSERT INTO order_items (id, order_id, dashboard_id, product_id, product_name, plan_name, quantity, price_cents, is_bump)
            VALUES (?,?,?,?,?,?,?,?,?)`,
      args: [
        newId(), orderId, dashboardId, item.productId ?? null, item.productName, item.planName ?? null,
        item.quantity ?? 1, item.priceCents ?? 0, item.isBump ? 1 : 0,
      ],
    })),
  ], 'write')

  // O bump pode chegar antes do principal: cada pedido novo tenta ligar os dois lados.
  await linkBumps(dashboardId, order.createdAt).catch((e) => console.error('Order bumps:', e?.message))
  const parent = await db.execute({
    sql: `SELECT product_name FROM order_items WHERE is_bump = 0 AND order_id = (SELECT parent_id FROM orders WHERE id = ?) LIMIT 1`,
    args: [orderId],
  })
  const parentProduct = parent.rows[0] ? String((parent.rows[0] as DbRow).product_name) : null

  return { stale, platform, externalId: order.externalId, parentProduct, orderId, trafficSource: ref.trafficSource, adId, campaignId, visit: visit as MatchedVisit | null, visitorId }
}
