import { toCents, type NormalizedOrder } from './adapters/base'
import { typedRows, type DbRow } from '../db/query'
import { recoverOrderCapi } from '../meta/capi-recover'
import { db, initDb } from '../db'
import { integrationPlatform } from './integration-platform'
import { startTimeOf } from '../launch/launch'
import { cleanUtmValue, parseCheckoutUrl } from './manual-order-parse'
import { offerResolver } from '../offers/offers'
import { ingestOrder } from './orders'
import { parseAdRef, splitNameId, type Utms } from '../tracking/utm'
import { invalidateSummaries } from '../summary-cache'

export type ManualOrderInput = {
  platform?: string
  externalId: string
  status?: 'paid' | 'waiting_payment'
  productName: string
  gross?: string | number
  net?: string | number
  fee?: string | number
  grossCents?: number
  netCents?: number
  feeCents?: number
  currency?: string
  paymentMethod?: string | null
  installments?: number | string | null
  createdAtLocal?: string | null
  createdAtIso?: string | null
  customerName?: string | null
  customerEmail?: string | null
  customerPhone?: string | null
  customerDoc?: string | null
  customerCountry?: string | null
  checkoutUrl?: string | null
  utms?: Utms | null
  campaignId?: string | null
  adsetId?: string | null
  adId?: string | null
  sendToMeta?: boolean
}

const UTM_KEYS = ['src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

function toOrderIso(localOrIso: string | null | undefined, tzOffset: number): string {
  const raw = String(localOrIso || '').trim()
  if (!raw) return new Date().toISOString()
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) {
    const withOffset = startTimeOf(raw, tzOffset)
    const parsed = withOffset ? Date.parse(withOffset) : NaN
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString()
  }
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString()
}

function cleanId(v: unknown): string | null {
  const s = String(v ?? '').trim()
  return s || null
}

async function fetchAdObjectsByIds(dashboardId: string, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return [] as any[]
  const r = await db.execute({
    sql: `SELECT level, object_id, name, account_id, campaign_id, adset_id FROM ad_objects
          WHERE dashboard_id = ? AND object_id IN (${unique.map(() => '?').join(',')})`,
    args: [dashboardId, ...unique],
  })
  return r.rows
}

export async function createManualOrder(dashboardId: string, input: ManualOrderInput) {
  await initDb()
  const externalId = String(input.externalId || '').trim()
  if (!externalId) throw new Error('Informe o ID da venda.')

  const productName = String(input.productName || '').trim()
  if (!productName) throw new Error('Informe o nome do produto.')

  const status = input.status === 'waiting_payment' ? 'waiting_payment' : 'paid'
  const dashRow = typedRows<DbRow>(await db.execute({ sql: `SELECT tz_offset, currency FROM dashboards WHERE id = ? LIMIT 1`, args: [dashboardId] }))[0]
  const tzOffset = Number(dashRow?.tz_offset ?? -3)
  const currency = String(input.currency || dashRow?.currency || 'BRL').trim().toUpperCase() || 'BRL'

  const parsedUrl = parseCheckoutUrl(String(input.checkoutUrl || ''))
  const mergedUtms: Record<string, string | null> = {}
  for (const key of UTM_KEYS) {
    const val = cleanUtmValue(parsedUrl.utms[key]) ?? cleanUtmValue(input.utms?.[key])
    if (val) mergedUtms[key] = val
  }

  const platformRaw = String(input.platform || parsedUrl.platform || 'cakto').trim().toLowerCase()
  const platform = integrationPlatform(platformRaw)

  const grossCents = input.grossCents != null ? Math.round(input.grossCents) : toCents(input.gross ?? 0)
  const feeCents = input.feeCents != null ? Math.round(input.feeCents) : input.fee != null && input.fee !== '' ? toCents(input.fee) : 0
  const netCents = input.netCents != null ? Math.round(input.netCents) : input.net != null && input.net !== '' ? toCents(input.net) : Math.max(0, grossCents - feeCents)
  if (grossCents <= 0 && netCents <= 0) throw new Error('Informe um valor maior que zero.')

  // Resolve hierarquia da Meta (selecao manual ou fallback por nome nas UTMs).
  const explicitCampaignId = cleanId(input.campaignId)
  const explicitAdsetId = cleanId(input.adsetId)
  const explicitAdId = cleanId(input.adId)
  const hasExplicit = Boolean(explicitCampaignId || explicitAdsetId || explicitAdId)

  let resolvedAccountId: string | null = null
  let resolvedCampaignId: string | null = explicitCampaignId
  let resolvedAdsetId: string | null = explicitAdsetId
  let resolvedAdId: string | null = explicitAdId
  let resolvedCampaignName: string | null = null
  let resolvedAdsetName: string | null = null
  let resolvedAdName: string | null = null

  if (hasExplicit) {
    const rows = await fetchAdObjectsByIds(dashboardId, [explicitCampaignId, explicitAdsetId, explicitAdId].filter(Boolean) as string[])
    const find = (id: string | null, level: string) => (id ? rows.find((r) => r.level === level && String(r.object_id) === id) : undefined)
    let campRow = find(explicitCampaignId, 'campaign')
    let adsetRow = find(explicitAdsetId, 'adset')
    const adRow = find(explicitAdId, 'ad')

    if (explicitCampaignId && adRow && String(adRow.campaign_id) !== explicitCampaignId) {
      throw new Error('Este anúncio não pertence à campanha escolhida.')
    }
    if (explicitCampaignId && adsetRow && String(adsetRow.campaign_id) !== explicitCampaignId) {
      throw new Error('Este conjunto não pertence à campanha escolhida.')
    }

    resolvedAdId = explicitAdId
    resolvedAdsetId = adRow?.adset_id ? String(adRow.adset_id) : explicitAdsetId
    resolvedCampaignId = explicitCampaignId ?? (adRow?.campaign_id ? String(adRow.campaign_id) : adsetRow?.campaign_id ? String(adsetRow.campaign_id) : null)

    const missingIds: string[] = []
    if (resolvedCampaignId && !campRow) missingIds.push(resolvedCampaignId)
    if (resolvedAdsetId && !adsetRow) missingIds.push(resolvedAdsetId)
    if (missingIds.length) {
      const extra = await fetchAdObjectsByIds(dashboardId, missingIds)
      campRow ||= resolvedCampaignId ? extra.find((r) => r.level === 'campaign' && String(r.object_id) === resolvedCampaignId) : undefined
      adsetRow ||= resolvedAdsetId ? extra.find((r) => r.level === 'adset' && String(r.object_id) === resolvedAdsetId) : undefined
    }

    resolvedAccountId = campRow?.account_id ?? adsetRow?.account_id ?? adRow?.account_id ?? null
    resolvedAccountId = resolvedAccountId ? String(resolvedAccountId) : null
    resolvedCampaignName = campRow?.name ? String(campRow.name) : null
    resolvedAdsetName = adsetRow?.name ? String(adsetRow.name) : null
    resolvedAdName = adRow?.name ? String(adRow.name) : null
  } else {
    const parsedRef = parseAdRef(mergedUtms as Utms, parsedUrl.clickIds)
    if (!parsedRef.campaignId && !parsedRef.adsetId && !parsedRef.adId && parsedRef.campaignName) {
      const campHit = typedRows<DbRow>(await db.execute({
        sql: `SELECT object_id, name, account_id FROM ad_objects
              WHERE dashboard_id = ? AND level = 'campaign' AND lower(name) = lower(?)
              ORDER BY (effective_status = 'ACTIVE') DESC, updated_at DESC LIMIT 1`,
        args: [dashboardId, parsedRef.campaignName],
      }))[0]
      if (campHit) {
        resolvedCampaignId = String(campHit.object_id)
        resolvedAccountId = campHit.account_id ? String(campHit.account_id) : null
        resolvedCampaignName = String(campHit.name)
        if (parsedRef.adsetName) {
          const adsetHit = typedRows<DbRow>(await db.execute({
            sql: `SELECT object_id, name FROM ad_objects
                  WHERE dashboard_id = ? AND level = 'adset' AND campaign_id = ? AND lower(name) = lower(?)
                  ORDER BY (effective_status = 'ACTIVE') DESC, updated_at DESC LIMIT 1`,
            args: [dashboardId, resolvedCampaignId, parsedRef.adsetName],
          }))[0]
          if (adsetHit) {
            resolvedAdsetId = String(adsetHit.object_id)
            resolvedAdsetName = String(adsetHit.name)
          }
        }
        if (parsedRef.adName) {
          const adHit = typedRows<DbRow>(await db.execute({
            sql: `SELECT object_id, name, adset_id FROM ad_objects
                  WHERE dashboard_id = ? AND level = 'ad' AND campaign_id = ? AND lower(name) = lower(?)
                  ORDER BY (effective_status = 'ACTIVE') DESC, updated_at DESC LIMIT 1`,
            args: [dashboardId, resolvedCampaignId, parsedRef.adName],
          }))[0]
          if (adHit) {
            resolvedAdId = String(adHit.object_id)
            resolvedAdName = String(adHit.name)
            if (!resolvedAdsetId && adHit.adset_id) resolvedAdsetId = String(adHit.adset_id)
          }
        }
      }
    }
  }

  if (resolvedCampaignId || resolvedAdsetId || resolvedAdId) {
    mergedUtms.utm_source ||= 'FB'
    if (resolvedCampaignId && (!mergedUtms.utm_campaign || !splitNameId(mergedUtms.utm_campaign).id)) {
      mergedUtms.utm_campaign = resolvedCampaignName ? `${resolvedCampaignName}|${resolvedCampaignId}` : resolvedCampaignId
    }
    if (resolvedAdsetId && (!mergedUtms.utm_medium || !splitNameId(mergedUtms.utm_medium).id)) {
      mergedUtms.utm_medium = resolvedAdsetName ? `${resolvedAdsetName}|${resolvedAdsetId}` : resolvedAdsetId
    }
    if (resolvedAdId && (!mergedUtms.utm_content || !splitNameId(mergedUtms.utm_content).id)) {
      mergedUtms.utm_content = resolvedAdName ? `${resolvedAdName}|${resolvedAdId}` : resolvedAdId
    }
  }

  const createdAt = input.createdAtIso
    ? toOrderIso(input.createdAtIso, tzOffset)
    : toOrderIso(input.createdAtLocal, tzOffset)
  const createdMs = Date.parse(createdAt)
  const fbc = parsedUrl.clickIds.fbclid ? `fb.1.${Number.isFinite(createdMs) ? createdMs : Date.now()}.${parsedUrl.clickIds.fbclid}` : null
  const installmentsNum = Number(input.installments)

  const order: NormalizedOrder = {
    externalId,
    status,
    paymentMethod: input.paymentMethod ? String(input.paymentMethod).trim().toLowerCase() : null,
    installments: Number.isFinite(installmentsNum) && installmentsNum > 0 ? Math.trunc(installmentsNum) : null,
    saleType: 'producer',

    customerName: String(input.customerName || '').trim() || null,
    customerEmail: String(input.customerEmail || '').trim().toLowerCase() || null,
    customerPhone: String(input.customerPhone || '').replace(/\D/g, '') || null,
    customerDoc: String(input.customerDoc || '').replace(/\D/g, '') || null,
    customerCountry: String(input.customerCountry || '').trim().toUpperCase() || (currency === 'BRL' ? 'BR' : null),

    currency,
    grossCents: grossCents || netCents + feeCents,
    netCents,
    gatewayFeeCents: feeCents || Math.max(0, grossCents - netCents),

    utms: mergedUtms as Utms,
    clickIds: parsedUrl.clickIds,
    visitorId: parsedUrl.visitorId,
    fbc,

    createdAt,
    approvedAt: status === 'paid' ? createdAt : null,
    refundedAt: null,

    items: [{ productName, quantity: 1, priceCents: grossCents || netCents + feeCents, isBump: false }],
  }

  const result = await ingestOrder(dashboardId, platform, order, { manual: true, ...input, utms: mergedUtms }, {
    id: `manual:${platform}`,
    name: `${platform.charAt(0).toUpperCase() + platform.slice(1)} (manual)`,
    currency,
  })

  // Garante o vinculo escolhido manualmente mesmo quando ja existia um pedido sem atribuicao.
  if (hasExplicit) {
    if (!resolvedAccountId && resolvedCampaignId) {
      const ins = typedRows<DbRow>(await db.execute({
        sql: `SELECT account_id FROM ad_insights WHERE dashboard_id = ? AND campaign_id = ? LIMIT 1`,
        args: [dashboardId, resolvedCampaignId],
      }))[0]
      if (ins?.account_id) resolvedAccountId = String(ins.account_id)
    }
    await db.execute({
      sql: `UPDATE orders SET
              traffic_source = 'meta',
              account_id     = COALESCE(?, account_id),
              campaign_id    = ?,
              adset_id       = ?,
              ad_id          = ?,
              utm_source     = COALESCE(?, utm_source),
              utm_campaign   = COALESCE(?, utm_campaign),
              utm_medium     = COALESCE(?, utm_medium),
              utm_content    = COALESCE(?, utm_content),
              manual_link    = CASE WHEN ? IS NULL THEN COALESCE(manual_link, json_object('traffic_source', 'organic', 'account_id', NULL, 'campaign_id', NULL, 'adset_id', NULL, 'ad_id', NULL)) ELSE manual_link END,
              updated_at     = datetime('now')
            WHERE id = ? AND dashboard_id = ?`,
      args: [
        resolvedAccountId,
        resolvedCampaignId,
        resolvedAdsetId,
        resolvedAdId,
        mergedUtms.utm_source ?? null,
        mergedUtms.utm_campaign ?? null,
        mergedUtms.utm_medium ?? null,
        mergedUtms.utm_content ?? null,
        resolvedAdId,
        result.orderId,
        dashboardId,
      ],
    })
  } else {
    const check = typedRows<DbRow>(await db.execute({
      sql: `SELECT campaign_id, account_id FROM orders WHERE id = ? AND dashboard_id = ? LIMIT 1`,
      args: [result.orderId, dashboardId],
    }))[0]
    if (check?.campaign_id && !check?.account_id) {
      const ins = typedRows<DbRow>(await db.execute({
        sql: `SELECT account_id FROM ad_insights WHERE dashboard_id = ? AND campaign_id = ? LIMIT 1`,
        args: [dashboardId, String(check.campaign_id)],
      }))[0]
      if (ins?.account_id) {
        await db.execute({
          sql: `UPDATE orders SET account_id = ?, updated_at = datetime('now') WHERE id = ? AND dashboard_id = ?`,
          args: [String(ins.account_id), result.orderId, dashboardId],
        })
      }
    }
  }

  invalidateSummaries()
  let capi: Awaited<ReturnType<typeof recoverOrderCapi>> | null = null
  if (input.sendToMeta !== false) {
    const events: ('InitiateCheckout' | 'Purchase')[] = status === 'paid' ? ['InitiateCheckout', 'Purchase'] : ['InitiateCheckout']
    capi = await recoverOrderCapi(dashboardId, result.orderId, events)
  }

  const saved = typedRows<DbRow>(await db.execute({
    sql: `SELECT traffic_source, account_id, campaign_id, adset_id, ad_id FROM orders WHERE id = ? AND dashboard_id = ? LIMIT 1`,
    args: [result.orderId, dashboardId],
  }))[0]
  const finalCampaignId = saved?.campaign_id ? String(saved.campaign_id) : null
  const finalAdsetId = saved?.adset_id ? String(saved.adset_id) : null
  const finalAdId = saved?.ad_id ? String(saved.ad_id) : null
  const finalObjects = await fetchAdObjectsByIds(dashboardId, [finalCampaignId, finalAdsetId, finalAdId].filter(Boolean) as string[])
  const nameAt = (id: string | null, level: string) => {
    const row = id ? finalObjects.find((r) => r.level === level && String(r.object_id) === id) : undefined
    return row?.name ? String(row.name) : null
  }
  const resolver = await offerResolver(dashboardId)
  const offerName = resolver.ofOrder(productName, finalCampaignId)

  return {
    ok: true,
    orderId: result.orderId,
    createdAt,
    trafficSource: saved?.traffic_source ? String(saved.traffic_source) : result.trafficSource,
    accountId: saved?.account_id ? String(saved.account_id) : null,
    campaignId: finalCampaignId,
    campaignName: nameAt(finalCampaignId, 'campaign'),
    adsetId: finalAdsetId,
    adsetName: nameAt(finalAdsetId, 'adset'),
    adId: finalAdId,
    adName: nameAt(finalAdId, 'ad'),
    offerName,
    capi,
  }
}
