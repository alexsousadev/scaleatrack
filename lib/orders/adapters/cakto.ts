import { normalizeVisitorId } from '../../tracking/attribution'
import { COMMON_STATUS, NormalizedOrder, OrderStatus, currencyIn, idsFrom, extractUtms, mapStatus, pick, toCents, toIso } from './base'

const STATUS: Record<string, OrderStatus> = {
  ...COMMON_STATUS,
  PURCHASE_APPROVED: 'paid',
  PAID: 'paid',
  APPROVED: 'paid',
  SUBSCRIPTION_RENEWED: 'paid',
  PURCHASE_REFUSED: 'refused',
  REFUSED: 'refused',
  REFUND: 'refunded',
  REFUNDED: 'refunded',
  CHARGEBACK: 'chargedback',
  WAITING_PAYMENT: 'waiting_payment',
  PENDING: 'waiting_payment',
  PIX_GERADO: 'waiting_payment',
  BOLETO_GERADO: 'waiting_payment',
  PICPAY_GERADO: 'waiting_payment',
  OPENFINANCE_NUBANK_GERADO: 'waiting_payment',
  PIX_EXPIRADO: 'refused',
  BOLETO_VENCIDO: 'refused',
  BOLETO_EXPIRADO: 'refused',
  PICPAY_EXPIRADO: 'refused',
  OPENFINANCE_NUBANK_EXPIRADO: 'refused',
  PURCHASE_CANCELED: 'refused',
  SUBSCRIPTION_RENEWAL_REFUSED: 'refused',
}

function mergeCheckoutUrl(
  rawUrl: unknown,
  utms: Record<string, string | null | undefined>,
  clickIds: Record<string, string | null>,
  visitorId: string | null,
) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return visitorId
  try {
    const qs = new URL(rawUrl.trim()).searchParams
    for (const key of ['src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const v = qs.get(key)?.trim()
      if (v && !utms[key]) utms[key] = v
    }
    for (const key of ['fbclid', 'gclid', 'ttclid']) {
      const v = qs.get(key)?.trim()
      if (v && !clickIds[key]) clickIds[key] = v
    }
    return visitorId || normalizeVisitorId(qs.get('rt_vid') || qs.get('visitor_id'))
  } catch {
    return visitorId
  }
}

export function normalizeCakto(payload: any): NormalizedOrder | null {
  const evt = String(payload?.event || '').toUpperCase().replace(/[\s-]/g, '_')
  if (evt === 'CHECKOUT_ABANDONMENT' || evt === 'ABANDONED_CART') return null

  const data = payload?.data ?? payload
  const externalId = pick(data, ['id', 'transaction_id', 'order_id', 'refId'])
  if (!externalId) return null

  const status =
    mapStatus(pick(payload, ['event']), STATUS) ?? mapStatus(pick(data, ['status']), STATUS)
  if (!status) return null

  const extracted = extractUtms(payload)
  const utms = { ...extracted.utms } as Record<string, string | null | undefined>
  const clickIds = { ...extracted.clickIds }
  const visitorId = mergeCheckoutUrl(pick(data, ['checkoutUrl', 'checkout_url']), utms, clickIds, extracted.visitorId)

  const gross = toCents(pick(data, ['amount', 'baseAmount', 'total', 'offer.price']))
  const rawFees = pick(data, ['fees', 'fee'])
  const fees = rawFees != null ? toCents(rawFees) : 0
  const comms: any[] = Array.isArray(data?.commissions) ? data.commissions : []
  const producer = comms.find((c) => String(c?.type || '').toLowerCase() === 'producer')
  const affiliate = comms.find((c) => String(c?.type || '').toLowerCase() === 'affiliate')
  const share = producer ?? affiliate
  const commissionFallback = pick(data, ['commission', 'producerCommission', 'netAmount'])
  const net = share?.commissionValue != null
    ? toCents(share.commissionValue)
    : commissionFallback != null
      ? toCents(commissionFallback)
      : Math.max(0, gross - fees)

  const product = pick(data, ['product']) ?? {}
  const offer = pick(data, ['offer']) ?? {}
  const bumps: any[] = Array.isArray(data?.orderBumps) ? data.orderBumps : []

  const items = [
    {
      productId: product.id ?? null,
      productName: product.name ?? 'Sem nome',
      planName: offer.name ?? null,
      quantity: 1,
      priceCents: gross,
      isBump: false,
    },
    ...bumps.map((b) => ({
      productId: b?.product?.id ?? null,
      productName: b?.product?.name ?? b?.name ?? 'Order bump',
      quantity: 1,
      priceCents: toCents(b?.amount ?? b?.price),
      isBump: true,
    })),
  ]

  return {
    externalId: String(externalId),
    aliases: idsFrom(data, ['id', 'transaction_id', 'order_id', 'refId']),
    status,
    paymentMethod: normalizeMethod(pick(data, ['paymentMethod', 'payment_method'])),
    installments: Number(pick(data, ['installments'])) || null,
    isRecurring: !!pick(data, ['subscription', 'subscriptionId']),
    saleType: !producer && affiliate ? 'affiliate' : 'producer',

    customerName: pick(data, ['customer.name']) ?? null,
    customerEmail: pick(data, ['customer.email']) ?? null,
    customerPhone: pick(data, ['customer.phone']) ?? null,
    customerDoc: pick(data, ['customer.docNumber', 'customer.document']) ?? null,
    customerCity: pick(data, ['address.city', 'customer.address.city', 'customer.city']) ?? null,
    customerState: pick(data, ['address.state', 'customer.address.state', 'customer.state']) ?? null,
    customerZip: pick(data, ['address.zipcode', 'address.zip_code', 'customer.address.zipcode', 'customer.address.zip_code', 'customer.zipcode']) ?? null,
    customerCountry: pick(data, ['address.country', 'customer.address.country', 'customer.country']) ?? null,
    customerIp: pick(data, ['customer.ip', 'ip']) ?? null,

    currency: currencyIn(payload, pick(data, ['amount', 'baseAmount', 'total', 'offer.price'])),
    grossCents: gross,
    netCents: net,
    gatewayFeeCents: fees || Math.max(0, gross - net),

    utms,
    clickIds,
    visitorId,

    createdAt: toIso(pick(data, ['createdAt', 'created_at'])),
    approvedAt: status === 'paid' ? toIso(pick(data, ['paidAt', 'approvedAt', 'updatedAt'])) : null,
    refundedAt: status === 'refunded' || status === 'chargedback' ? toIso(pick(data, ['refundedAt', 'updatedAt'])) : null,

    items,
  }
}

function normalizeMethod(m: unknown): string | null {
  if (!m) return null
  const s = String(m).toLowerCase()
  if (s.includes('pix')) return 'pix'
  if (s.includes('credit') || s.includes('card') || s.includes('cartao')) return 'credit_card'
  if (s.includes('boleto') || s.includes('slip')) return 'boleto'
  return s
}
