import { COMMON_STATUS, currencyIn, idsFrom, extractUtms, mapStatus, toCents, toIso, type NormalizedOrder, type OrderStatus } from './base'

const STATUS: Record<string, OrderStatus> = {
  ...COMMON_STATUS,
  PAID: 'paid',
  CONFIRMED: 'paid',
  APPROVED: 'paid',
  PENDING: 'waiting_payment',
  WAITING_PAYMENT: 'waiting_payment',
  REFUSED: 'refused',
  FAILED: 'refused',
  EXPIRED: 'refused',
  REFUNDED: 'refunded',
  CHARGEBACK: 'chargedback',
  CHARGEDBACK: 'chargedback',
  MED: 'chargedback',
}

const EVENT: Record<string, OrderStatus> = {
  'checkout.paid': 'paid',
  'checkout.refunded': 'refunded',
  'checkout.chargeback': 'chargedback',
  'checkout.expired': 'refused',
  'checkout.failed': 'refused',
  'checkout.canceled': 'refused',
}

/**
 * XPag Checkout (Checkout -> Criar webhook). Valores em unidades da moeda
 * ({ amount: 197, fee: 9.85, net: 187.15 }), assinatura HMAC-SHA256 do corpo em X-Webhook-Signature.
 */
/** "2026-10-21 14:30:11" vem no fuso da XPag; usa o do sent_at (padrao -03:00). */
function xpagTime(value: unknown, sentAt: unknown): string {
  const s = String(value || '')
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) return toIso(value)
  const offset = String(sentAt || '').match(/([+-]\d{2}:\d{2})$/)?.[1] ?? '-03:00'
  return toIso(s.replace(' ', 'T') + offset)
}

export function normalizeXpag(payload: any): NormalizedOrder | null {
  const order = payload?.order
  if (!order || typeof order !== 'object') return null
  const event = String(payload.event || '').toLowerCase()
  // Carrinho abandonado nao e pedido.
  if (/abandon/.test(event) || /abandon/i.test(String(order.status || ''))) return null
  const status = EVENT[event] ?? mapStatus(order.status, STATUS)
  if (!status) return null
  const externalId = order.reference || order.id
  if (!externalId) return null

  const gross = toCents(order.amount)
  const fee = toCents(order.fee)
  const net = order.net != null ? toCents(order.net) : gross - fee
  const buyer = payload.buyer ?? {}
  const tracking = payload.tracking ?? {}
  const { utms, clickIds, visitorId } = extractUtms(payload)
  clickIds.gclid ||= tracking.gclid || null
  clickIds.ttclid ||= tracking.ttclid || null

  return {
    externalId: String(externalId),
    aliases: idsFrom(order, ['reference', 'id']),
    status,
    paymentMethod: order.method ? String(order.method).toLowerCase() : null,
    installments: Number(order.installments) || null,
    isRecurring: false,
    saleType: 'producer',
    grossCents: gross,
    netCents: net,
    gatewayFeeCents: fee,
    currency: currencyIn(payload),
    customerName: buyer.name || null,
    customerEmail: buyer.email || null,
    customerPhone: buyer.phone || null,
    customerDoc: buyer.document || null,
    customerCountry: buyer.country || null,
    customerIp: tracking.ip || buyer.ip || null,
    userAgent: tracking.user_agent || tracking.useragent || null,
    fbp: tracking.fbp || null,
    fbc: tracking.fbc || null,
    utms, clickIds, visitorId,
    createdAt: xpagTime(order.created_at, payload.sent_at),
    approvedAt: status === 'paid' ? xpagTime(order.paid_at, payload.sent_at) : null,
    refundedAt: status === 'refunded' || status === 'chargedback' ? xpagTime(order.refunded_at || payload.sent_at, payload.sent_at) : null,
    items: [
      {
        productId: payload.product?.id != null ? String(payload.product.id) : null,
        productName: payload.product?.name || payload.link?.name || 'Sem nome',
        quantity: 1,
        priceCents: gross,
      },
    ],
  }
}
