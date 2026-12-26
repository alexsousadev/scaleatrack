import { COMMON_STATUS, NormalizedOrder, OrderStatus, extractUtms, idsFrom, mapStatus, pick, toCents, toIso } from './base'

const STATUS: Record<string, OrderStatus> = {
  ...COMMON_STATUS,
  PURCHASE_APPROVED: 'paid',
  PURCHASE_COMPLETE: 'paid',
  APPROVED: 'paid',
  COMPLETE: 'paid',
  PURCHASE_CANCELED: 'refused',
  CANCELED: 'refused',
  CANCELLED: 'refused',
  PURCHASE_EXPIRED: 'refused',
  EXPIRED: 'refused',
  NO_FUNDS: 'refused',
  PURCHASE_REFUNDED: 'refunded',
  REFUNDED: 'refunded',
  PURCHASE_CHARGEBACK: 'chargedback',
  CHARGEBACK: 'chargedback',
  PURCHASE_BILLET_PRINTED: 'waiting_payment',
  PRINTED_BILLET: 'waiting_payment',
  BILLET_PRINTED: 'waiting_payment',
  PURCHASE_DELAYED: 'waiting_payment',
  OVERDUE: 'waiting_payment',
  PRE_ORDER: 'waiting_payment',
  PROCESSING_TRANSACTION: 'waiting_payment',
  UNDER_ANALISYS: 'waiting_payment',
  UNDER_ANALYSIS: 'waiting_payment',
  DELAYED: 'waiting_payment',
  BLOCKED: 'refused',
  PURCHASE_BLOCKED: 'refused',
  WAITING_PAYMENT: 'waiting_payment',
  STARTED: 'waiting_payment',
}

export function normalizeHotmart(payload: any): NormalizedOrder | null {
  if (payload?.event === 'PURCHASE_OUT_OF_SHOPPING_CART') return null
  const data = payload?.data ?? payload
  const purchase = data?.purchase ?? {}
  const externalId = pick(purchase, ['transaction'])
  if (!externalId) return null

  const status = mapStatus(pick(payload, ['event']), STATUS) ?? mapStatus(pick(purchase, ['status']), STATUS)
  if (!status) return null

  // O webhook 2.0 entrega src, sck e xcod em purchase.origin.
  const { utms, clickIds, visitorId } = extractUtms(payload, ['data.purchase.origin', 'data.purchase.tracking', 'data.tracking'])

  const price = purchase.price ?? purchase.full_price ?? purchase.original_offer_price ?? {}

  // A comissao do produtor vem na lista de commissions com source PRODUCER.
  const commissions: any[] = Array.isArray(data?.commissions) ? data.commissions : []
  const producer = commissions.find((c) => String(c?.source || '').toUpperCase() === 'PRODUCER')
  const affiliate = commissions.find((c) => String(c?.source || '').toUpperCase() === 'AFFILIATE')
  // Preco do comprador e comissao podem ter moedas diferentes. A conversao
  // informada pela Hotmart tem prioridade sobre qualquer cotacao externa.
  const currencyOf = (value: any) => String(value?.currency_value ?? value?.currency_code ?? 'BRL').toUpperCase()
  const rates = new Map<string, number>([['BRL', 1]])
  for (const commission of commissions) {
    const conversion = commission.currency_conversion
    if (conversion?.converted_to_currency === 'BRL' && Number(conversion.conversion_rate) > 0) {
      rates.set(currencyOf(commission), Number(conversion.conversion_rate))
    }
  }
  const inReais = (value: any): number => {
    const conversion = value?.currency_conversion
    if (conversion?.converted_to_currency === 'BRL' && conversion.converted_value != null) {
      return toCents(conversion.converted_value)
    }
    const rate = rates.get(currencyOf(value))
    if (rate == null) throw new Error(`Hotmart: conversao para BRL ausente (${currencyOf(value)})`)
    return Math.round(toCents(value?.value) * rate)
  }
  // Em vendas internacionais, as parcelas da distribuicao (incluindo a taxa
  // MARKETPLACE) fornecem o bruto na moeda de liquidacao, antes das comissoes.
  const hasReais = (value: any) => rates.has(currencyOf(value)) || value?.currency_conversion?.converted_to_currency === 'BRL'
  const share = producer ?? affiliate
  const allIn = (test: (c: any) => boolean) => commissions.length > 0 && commissions.every(test)
  let currency = 'BRL', gross: number, net: number
  if (hasReais(share ?? price)) {
    gross = hasReais(price) ? inReais(price) : allIn(hasReais) ? commissions.reduce((sum, c) => sum + inReais(c), 0) : inReais(share)
    net = share ? inReais(share) : gross
  } else {
    // Sem a conversao da Hotmart: devolve na moeda da comissao e o painel converte pela cotacao do dia.
    currency = currencyOf(share ?? price)
    const same = (c: any) => currencyOf(c) === currency
    gross = same(price) ? toCents(price.value) : allIn(same) ? commissions.reduce((sum, c) => sum + toCents(c.value), 0) : toCents(share.value)
    net = share ? toCents(share.value) : gross
  }
  const original = currency === 'BRL' && share && currencyOf(share) !== 'BRL' ? { currency: currencyOf(share), netCents: toCents(share.value) } : undefined

  const product = data?.product ?? {}
  const buyer = data?.buyer ?? {}

  return {
    externalId: String(externalId),
    aliases: idsFrom(purchase, ['transaction', 'order_ref']),
    status,
    paymentMethod: normalizeMethod(pick(purchase, ['payment.type'])),
    installments: Number(pick(purchase, ['payment.installments_number'])) || null,
    isRecurring: !!pick(data, ['subscription']),
    saleType: !producer && affiliate ? 'affiliate' : 'producer',

    customerName: buyer.name ?? null,
    customerEmail: buyer.email ?? null,
    customerPhone: pick(buyer, ['checkout_phone', 'phone']) ?? null,
    customerDoc: pick(buyer, ['document']) ?? null,
    customerCity: pick(buyer, ['address.city']) ?? null,
    customerState: pick(buyer, ['address.state']) ?? null,
    customerZip: pick(buyer, ['address.zipcode', 'address.zip_code']) ?? null,
    customerCountry: pick(buyer, ['address.country_iso', 'address.country']) ?? null,
    customerIp: pick(buyer, ['ip']) ?? null,

    currency,
    original,
    gatewayFeeCents: Math.max(0, gross - net),
    grossCents: gross,
    netCents: net,

    createdAt: toIso(pick(purchase, ['order_date']) ?? pick(payload, ['creation_date'])),
    approvedAt: status === 'paid' ? toIso(pick(purchase, ['approved_date', 'order_date'])) : null,
    refundedAt: status === 'refunded' || status === 'chargedback' ? toIso(pick(payload, ['creation_date'])) : null,

    utms,
    clickIds,
    visitorId,

    items: [
      {
        productId: product.id != null ? String(product.id) : null,
        productName: product.name ?? 'Sem nome',
        planName: pick(purchase, ['offer.code']) ?? null,
        quantity: 1,
        priceCents: gross,
        // A Hotmart marca is_order_bump tambem no pedido principal; so o bump traz o codigo dele.
        isBump: !!purchase.order_bump?.parent_purchase_transaction,
      },
    ],
  }
}

function normalizeMethod(m: unknown): string | null {
  if (!m) return null
  const s = String(m).toUpperCase()
  if (s.includes('PIX')) return 'pix'
  if (s.includes('CREDIT') || s.includes('CARD')) return 'credit_card'
  if (s.includes('BILLET') || s.includes('BOLETO')) return 'boleto'
  if (s.includes('PAYPAL')) return 'paypal'
  return s.toLowerCase()
}
