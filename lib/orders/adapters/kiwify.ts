import { COMMON_STATUS, NormalizedOrder, OrderStatus, centsOrCents, idsFrom, currencyIn, extractUtms, mapStatus, pick, toCents, toIso } from './base'

const STATUS: Record<string, OrderStatus> = {
  ...COMMON_STATUS,
  PAID: 'paid',
  APPROVED: 'paid',
  ORDER_APPROVED: 'paid',
  SUBSCRIPTION_RENEWED: 'paid',
  WAITING_PAYMENT: 'waiting_payment',
  PENDING: 'waiting_payment',
  BOLETO_GENERATED: 'waiting_payment',
  BILLET_CREATED: 'waiting_payment',
  PIX_CREATED: 'waiting_payment',
  ORDER_PENDING: 'waiting_payment',
  PIX_GENERATED: 'waiting_payment',
  SUBSCRIPTION_LATE: 'waiting_payment',
  REFUSED: 'refused',
  ORDER_REJECTED: 'refused',
  REJECTED: 'refused',
  REFUNDED: 'refunded',
  ORDER_REFUNDED: 'refunded',
  CHARGEDBACK: 'chargedback',
  CHARGEBACK: 'chargedback',
}

/** Webhook da Kiwify (valores em Commissions vem em centavos inteiros). */
export function normalizeKiwify(payload: any): NormalizedOrder | null {
  const evt = String(payload?.webhook_event_type || '').toLowerCase()
  const rawStatus = String(payload?.order_status || '').toLowerCase()
  if (evt === 'cart_abandoned' || rawStatus === 'abandoned') return null

  const externalId = pick(payload, ['order_id', 'order_ref'])
  if (!externalId) return null

  const status = mapStatus(pick(payload, ['order_status']), STATUS) ?? mapStatus(pick(payload, ['webhook_event_type']), STATUS)
  if (!status) return null

  const { utms, clickIds, visitorId } = extractUtms(payload, ['TrackingParameters', 'tracking_parameters'])
  const comm = payload?.Commissions ?? payload?.commissions ?? {}
  const gross =
    comm.charge_amount != null
      ? centsOrCents(comm.charge_amount)
      : comm.product_base_price != null
        ? centsOrCents(comm.product_base_price)
        : toCents(pick(payload, ['total', 'amount']))
  const fee = comm.kiwify_fee != null ? centsOrCents(comm.kiwify_fee) : 0
  const net = comm.my_commission != null ? centsOrCents(comm.my_commission) : Math.max(0, gross - fee)
  const currency = typeof comm.currency === 'string' && /^[A-Z]{3}$/i.test(comm.currency.trim())
    ? comm.currency.trim().toUpperCase()
    : currencyIn(payload)

  const cust = payload?.Customer ?? payload?.customer ?? {}
  const prod = payload?.Product ?? payload?.product ?? {}
  const stores: any[] = Array.isArray(comm.commissioned_stores) ? comm.commissioned_stores : []
  const hasProducer = stores.some((s) => String(s?.type || '').toLowerCase() === 'producer')
  const hasAffiliate = stores.some((s) => String(s?.type || '').toLowerCase() === 'affiliate')

  return {
    externalId: String(externalId),
    aliases: idsFrom(payload, ['order_id', 'order_ref']),
    status,
    paymentMethod: normalizeMethod(pick(payload, ['payment_method', 'Payment.method'])),
    installments: Number(pick(payload, ['installments', 'payment_installments'])) || null,
    isRecurring: !!(payload?.Subscription || payload?.subscription_id),
    saleType: !hasProducer && hasAffiliate ? 'affiliate' : 'producer',

    customerName: cust.full_name ?? cust.name ?? ([cust.first_name, cust.last_name].filter(Boolean).join(' ') || null),
    customerEmail: cust.email ?? null,
    customerPhone: cust.mobile ?? cust.phone ?? null,
    customerDoc: cust.CPF ?? cust.CNPJ ?? cust.cpf ?? cust.document ?? null,
    customerCity: cust.city ?? cust.address?.city ?? null,
    customerState: cust.state ?? cust.address?.state ?? null,
    customerZip: cust.zipcode ?? cust.zip_code ?? cust.address?.zipcode ?? null,
    customerCountry: cust.country ?? cust.address?.country ?? null,
    customerIp: cust.ip ?? payload?.ip ?? null,

    currency,
    grossCents: gross,
    netCents: net,
    gatewayFeeCents: fee || Math.max(0, gross - net),

    utms,
    clickIds,
    visitorId,

    createdAt: toIso(pick(payload, ['created_at', 'order_created_at'])),
    approvedAt: status === 'paid' ? toIso(pick(payload, ['approved_date', 'updated_at'])) : null,
    refundedAt: status === 'refunded' || status === 'chargedback' ? toIso(pick(payload, ['refunded_at', 'updated_at', 'created_at'])) : null,

    items: [
      {
        productId: prod.product_id != null ? String(prod.product_id) : null,
        productName: prod.product_name ?? 'Sem nome',
        planName: prod.product_offer_name ?? null,
        quantity: 1,
        priceCents: gross,
        isBump: !!(payload?.order_bump || payload?.is_order_bump),
      },
    ],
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
