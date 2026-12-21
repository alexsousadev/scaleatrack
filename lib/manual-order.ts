import { toCents, type NormalizedOrder } from './adapters/base'
import { recoverOrderCapi } from './capi-recover'
import { db, initDb } from './db'
import { integrationPlatform } from './integration-platform'
import { startTimeOf } from './launch'
import { parseCheckoutUrl } from './manual-order-parse'
import { ingestOrder } from './orders'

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
  sendToMeta?: boolean
}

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

export async function createManualOrder(dashboardId: string, input: ManualOrderInput) {
  await initDb()
  const externalId = String(input.externalId || '').trim()
  if (!externalId) throw new Error('Informe o ID da venda.')

  const productName = String(input.productName || '').trim()
  if (!productName) throw new Error('Informe o nome do produto.')

  const status = input.status === 'waiting_payment' ? 'waiting_payment' : 'paid'
  const dashRow: any = (await db.execute({ sql: `SELECT tz_offset, currency FROM dashboards WHERE id = ? LIMIT 1`, args: [dashboardId] })).rows[0]
  const tzOffset = Number(dashRow?.tz_offset ?? -3)
  const currency = String(input.currency || dashRow?.currency || 'BRL').trim().toUpperCase() || 'BRL'

  const parsedUrl = parseCheckoutUrl(String(input.checkoutUrl || ''))
  const platformRaw = String(input.platform || parsedUrl.platform || 'cakto').trim().toLowerCase()
  const platform = integrationPlatform(platformRaw)

  const grossCents = input.grossCents != null ? Math.round(input.grossCents) : toCents(input.gross ?? 0)
  const feeCents = input.feeCents != null ? Math.round(input.feeCents) : input.fee != null && input.fee !== '' ? toCents(input.fee) : 0
  const netCents = input.netCents != null ? Math.round(input.netCents) : input.net != null && input.net !== '' ? toCents(input.net) : Math.max(0, grossCents - feeCents)
  if (grossCents <= 0 && netCents <= 0) throw new Error('Informe um valor maior que zero.')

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

    utms: parsedUrl.utms,
    clickIds: parsedUrl.clickIds,
    visitorId: parsedUrl.visitorId,
    fbc,

    createdAt,
    approvedAt: status === 'paid' ? createdAt : null,
    refundedAt: null,

    items: [{ productName, quantity: 1, priceCents: grossCents || netCents + feeCents, isBump: false }],
  }

  const result = await ingestOrder(dashboardId, platform, order, { manual: true, ...input }, {
    id: `manual:${platform}`,
    name: `${platform.charAt(0).toUpperCase() + platform.slice(1)} (manual)`,
    currency,
  })

  let capi: Awaited<ReturnType<typeof recoverOrderCapi>> | null = null
  if (input.sendToMeta !== false) {
    const events: ('InitiateCheckout' | 'Purchase')[] = status === 'paid' ? ['InitiateCheckout', 'Purchase'] : ['InitiateCheckout']
    capi = await recoverOrderCapi(dashboardId, result.orderId, events)
  }

  return {
    ok: true,
    orderId: result.orderId,
    trafficSource: result.trafficSource,
    campaignId: result.campaignId,
    adId: result.adId,
    capi,
  }
}
