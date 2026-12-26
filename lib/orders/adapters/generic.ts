import { normalizeLowify } from './lowify'
import { normalizeHotmart } from './hotmart'
import { normalizeWiapy } from './wiapy'
import { normalizeKiwify } from './kiwify'
import { normalizeCakto } from './cakto'
import { normalizeXpag } from './xpag'
import { COMMON_STATUS, NormalizedOrder, OrderStatus, currencyIn, extractUtms, idsFrom, mapStatus, pick, toCents, toIso } from './base'

const STATUS: Record<string, OrderStatus> = {
  ...COMMON_STATUS,
  PIX_GENERATED: 'waiting_payment',
  BOLETO_GENERATED: 'waiting_payment',
  PIX_EXPIRED: 'refused',
  BOLETO_EXPIRED: 'refused',
}

/**
 * AUTHORIZED e ambiguo: em cartao e so pre-autorizacao. O adaptador aberto nao ve a captura,
 * entao conta como paga, salvo se o aviso disser que ainda nao foi capturada (captured/capture = false).
 */
function genericStatus(payload: any): OrderStatus | null {
  const raws = [pick(payload, ['status']), pick(payload, ['event']), pick(payload, ['data.status']), pick(payload, ['data.event'])]
  for (const raw of raws) {
    if (typeof raw !== 'string') continue
    // "order.paid", "payment.approved": o que vem depois do ultimo ponto.
    for (const text of [raw, raw.split('.').pop() as string]) {
      if (text.trim().toUpperCase() === 'AUTHORIZED') {
        const captured = pick(payload, ['captured', 'capture', 'data.captured'])
        return captured === false || String(captured).toLowerCase() === 'false' ? 'waiting_payment' : 'paid'
      }
      const mapped = mapStatus(text, STATUS)
      if (mapped) return mapped
    }
  }
  return null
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
      /^(purchase_approved|purchase_refused|pix_gerado|boleto_gerado|picpay_gerado|openfinance_nubank_gerado|pix_expirado|boleto_vencido|boleto_expirado|refund|chargeback|checkout_abandonment)$/i.test(String(payload.event || '')))
  ) return normalizeCakto(payload)
  if (payload?.order && typeof payload.order === 'object' && /^checkout\./.test(String(payload.event || ''))) return normalizeXpag(payload)
  if (payload?.data?.purchase?.transaction) return normalizeHotmart(payload)
  // So e Wiapy quando o payment traz id; senao um gateway generico com { payment: { method } } era descartado.
  if (payload?.payment && typeof payload.payment === 'object' && payload.payment.id) return normalizeWiapy(payload)
  const externalId = pick(payload, ['order_id', 'orderId', 'transaction_id', 'id', 'data.id'])
  if (!externalId) return null

  const status = genericStatus(payload)
  if (!status) return null

  const { utms, clickIds, visitorId } = extractUtms(payload)
  const gross = toCents(pick(payload, ['gross', 'total', 'amount', 'value', 'data.amount']))
  const netRaw = pick(payload, ['net', 'commission', 'data.commission'])

  return {
    externalId: String(externalId),
    aliases: idsFrom(payload, ['order_id', 'orderId', 'transaction_id', 'id', 'data.id']),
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
    approvedAt: status === 'paid' ? toIso(pick(payload, ['paid_at', 'approved_at'])) : null,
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
