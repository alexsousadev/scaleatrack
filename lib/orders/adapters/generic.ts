import { normalizeLowify } from './lowify'
import { normalizeHotmart } from './hotmart'
import { normalizeWiapy } from './wiapy'
import { normalizeKiwify } from './kiwify'
import { normalizeCakto } from './cakto'
import { normalizeXpag } from './xpag'
import { NormalizedOrder, OrderStatus, currencyIn, extractUtms, mapStatus, pick, toCents, toIso } from './base'

const STATUS: Record<string, OrderStatus> = {
  PAID: 'paid',
  APPROVED: 'paid',
  COMPLETED: 'paid',
  REFUSED: 'refused',
  DECLINED: 'refused',
  REFUNDED: 'refunded',
  CHARGEBACK: 'chargedback',
  CHARGEDBACK: 'chargedback',
  WAITING_PAYMENT: 'waiting_payment',
  PENDING: 'waiting_payment',
}

/**
 * Adaptador aberto: aceita qualquer gateway que consiga mandar um JSON com
 * order_id / status / value. Serve pra plugar plataforma nova sem escrever codigo.
 */
export function normalizeGeneric(payload: any): NormalizedOrder | null {
  if (payload?.order_id && payload.sale_amount != null && String(payload.event || '').startsWith('sale.')) return normalizeLowify(payload)
  if ((payload?.order_id || payload?.order_ref) && (payload?.Commissions || payload?.TrackingParameters || payload?.webhook_event_type)) return normalizeKiwify(payload)
  if (
    payload?.data &&
    typeof payload.data === 'object' &&
    (payload.data.paymentMethod || payload.data.offer_type || payload.data.checkoutUrl ||
      /^(purchase_approved|purchase_refused|pix_gerado|boleto_gerado|picpay_gerado|openfinance_nubank_gerado|refund|chargeback|checkout_abandonment)$/i.test(String(payload.event || '')))
  ) return normalizeCakto(payload)
  if (payload?.order && typeof payload.order === 'object' && /^checkout\./.test(String(payload.event || ''))) return normalizeXpag(payload)
  if (payload?.data?.purchase?.transaction) return normalizeHotmart(payload)
  // So e Wiapy quando o payment traz id; senao um gateway generico com { payment: { method } } era descartado.
  if (payload?.payment && typeof payload.payment === 'object' && payload.payment.id) return normalizeWiapy(payload)
  const externalId = pick(payload, ['order_id', 'orderId', 'transaction_id', 'id', 'data.id'])
  if (!externalId) return null

  const status = mapStatus(pick(payload, ['status', 'event', 'data.status']), STATUS)
  if (!status) return null

  const { utms, clickIds, visitorId } = extractUtms(payload)
  const gross = toCents(pick(payload, ['gross', 'total', 'amount', 'value', 'data.amount']))
  const netRaw = pick(payload, ['net', 'commission', 'data.commission'])

  return {
    externalId: String(externalId),
    status,
    paymentMethod: (pick(payload, ['payment_method', 'paymentMethod']) as string) ?? null,
    installments: Number(pick(payload, ['installments'])) || null,
    isRecurring: !!pick(payload, ['recurring', 'is_recurring']),
    saleType: 'producer',

    customerName: pick(payload, ['customer.name', 'buyer.name', 'customer_name']) ?? null,
    customerEmail: pick(payload, ['customer.email', 'buyer.email', 'customer_email']) ?? null,
    customerPhone: pick(payload, ['customer.phone', 'buyer.phone']) ?? null,
    customerDoc: pick(payload, ['customer.document']) ?? null,
    customerCity: pick(payload, ['customer.city', 'customer.address.city', 'buyer.address.city']) ?? null,
    customerState: pick(payload, ['customer.state', 'customer.address.state', 'buyer.address.state']) ?? null,
    customerZip: pick(payload, ['customer.zipcode', 'customer.zip_code', 'customer.zip', 'customer.address.zipcode', 'customer.address.zip_code', 'buyer.address.zipcode', 'buyer.address.zip_code']) ?? null,
    customerCountry: pick(payload, ['customer.country']) ?? null,
    customerIp: pick(payload, ['customer.ip', 'ip']) ?? null,

    currency: currencyIn(payload, pick(payload, ['gross', 'total', 'amount', 'value', 'data.amount'])),
    grossCents: gross,
    netCents: netRaw != null ? toCents(netRaw) : gross,

    utms,
    clickIds,
    visitorId,

    createdAt: toIso(pick(payload, ['created_at', 'createdAt', 'date'])),
    approvedAt: status === 'paid' ? toIso(pick(payload, ['paid_at', 'approved_at', 'created_at'])) : null,
    refundedAt: null,

    items: [
      {
        productId: pick(payload, ['product.id', 'product_id']) ?? null,
        productName: pick(payload, ['product.name', 'product_name', 'product']) ?? 'Sem nome',
        quantity: 1,
        priceCents: gross,
      },
    ],
  }
}
