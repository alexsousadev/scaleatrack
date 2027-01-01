import type { Utms } from '../../tracking/utm'
import { fbclidFromFbc, normalizeVisitorId, splitUtmSuffix, unpackTrackingCode } from '../../tracking/attribution'

export type OrderStatus = 'waiting_payment' | 'paid' | 'refused' | 'refunded' | 'chargedback'

export type NormalizedItem = {
  productId?: string | null
  productName: string
  planName?: string | null
  quantity?: number
  priceCents?: number
  isBump?: boolean
}

export type NormalizedOrder = {
  externalId: string
  /** Outros ids que a plataforma usa para o mesmo pedido (checkout, transacao...): ligam o aviso pendente ao pago. */
  aliases?: string[]
  status: OrderStatus
  paymentMethod?: string | null
  installments?: number | null
  isRecurring?: boolean
  saleType?: 'producer' | 'affiliate' | 'co-producer'

  customerName?: string | null
  customerEmail?: string | null
  customerPhone?: string | null
  customerDoc?: string | null
  customerCity?: string | null
  customerState?: string | null
  customerZip?: string | null
  customerCountry?: string | null
  customerIp?: string | null
  userAgent?: string | null
  fbp?: string | null
  fbc?: string | null

  /** Moeda de todos os valores abaixo. Vazio = a plataforma nao informou. */
  currency?: string
  /** O que a plataforma pagou, quando ela mesma ja converteu. */
  original?: { currency: string; netCents: number }
  grossCents: number
  netCents: number
  gatewayFeeCents?: number

  utms: Utms
  clickIds?: { fbclid?: string | null; gclid?: string | null; ttclid?: string | null }
  visitorId?: string | null

  createdAt: string // ISO
  approvedAt?: string | null
  refundedAt?: string | null

  items: NormalizedItem[]
}

/** Aceita 100, "100.00", "R$ 1.234,56", "1,234.56" e devolve centavos. */
export function toCents(input: unknown): number {
  if (input == null) return 0
  if (typeof input === 'number') return Math.round(input * 100)

  let s = String(input).trim()
  if (!s) return 0
  s = s.replace(/[^\d.,-]/g, '')
  if (!s) return 0

  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')

  if (lastComma > lastDot) {
    // formato pt-BR: 1.234,56
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    // formato en-US: 1,234.56
    s = s.replace(/,/g, '')
  }

  const n = parseFloat(s)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

/** Valores ja em centavos em alguns gateways. */
export function centsOrCents(input: unknown): number {
  if (typeof input === 'number' && Number.isInteger(input)) return input
  return toCents(input)
}

export function toIso(input: unknown): string {
  if (!input) return new Date().toISOString()
  if (typeof input === 'number') {
    // epoch em segundos ou milissegundos
    const ms = input < 1e12 ? input * 1000 : input
    const d = new Date(ms)
    return Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString()
  }
  const s = String(input)
  // "2026-03-19 14:22:01" (sem fuso) -> assume UTC
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') + 'Z' : s
  const d = new Date(normalized)
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

const CURRENCY_PATHS = ['currency', 'currency_code', 'data.currency', 'data.currency_code', 'payment.currency', 'data.payment.currency', 'sale.currency', 'order.currency', 'checkout.currency', 'product.currency']

/** Moeda informada no payload: campo proprio ou simbolo no valor ("US$ 9,90"). Nao adivinha. */
export function currencyIn(payload: any, amount?: unknown): string | undefined {
  const code = String(pick(payload, CURRENCY_PATHS) ?? '').trim().toUpperCase()
  if (/^[A-Z]{3}$/.test(code)) return code
  const text = typeof amount === 'string' ? amount : ''
  if (/R\$/.test(text)) return 'BRL'
  if (/US\$|USD/i.test(text)) return 'USD'
  if (/€|EUR/i.test(text)) return 'EUR'
  return undefined
}

/** Busca uma chave em varios caminhos possiveis do payload. */
export function pick(obj: any, paths: string[]): any {
  for (const path of paths) {
    let cur = obj
    let ok = true
    for (const key of path.split('.')) {
      if (cur == null || typeof cur !== 'object' || !(key in cur)) {
        ok = false
        break
      }
      cur = cur[key]
    }
    if (ok && cur !== null && cur !== undefined && cur !== '') return cur
  }
  return undefined
}

const UTM_FIELDS = ['src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

/**
 * Cada gateway coloca as UTMs num lugar. Em vez de um caminho fixo por gateway,
 * varremos os lugares conhecidos e, se o campo "src" vier com uma querystring
 * inteira dentro (acontece), abrimos ela tambem.
 */
export function extractUtms(payload: any, extraRoots: string[] = []): { utms: Utms; clickIds: Record<string, string | null>; visitorId: string | null } {
  const roots = [payload, ...extraRoots.map((p) => pick(payload, [p])), payload?.utm, payload?.utms, payload?.data, payload?.data?.utm, payload?.data?.utms, payload?.tracking, payload?.data?.tracking].filter(
    (r) => r && typeof r === 'object'
  )

  const utms: Record<string, string | null> = {}
  const clickIds: Record<string, string | null> = { fbclid: null, gclid: null, ttclid: null }
  let visitorId: string | null = null

  for (const root of roots) {
    for (const f of UTM_FIELDS) {
      if (!utms[f] && root[f]) utms[f] = String(root[f])
    }
    for (const c of ['fbclid', 'gclid', 'ttclid']) {
      if (!clickIds[c] && root[c]) clickIds[c] = String(root[c])
    }
    if (!visitorId && (root.rt_vid || root.visitor_id)) visitorId = String(root.rt_vid || root.visitor_id)
  }

  // src carregando a querystring inteira: "utm_source=FB&utm_campaign=..."
  const nested = utms.src || utms.sck
  if (nested && nested.includes('utm_')) {
    const qs = new URLSearchParams(nested.replace(/^\?/, ''))
    for (const f of UTM_FIELDS) {
      const v = qs.get(f)
      if (v && (!utms[f] || f === 'src')) utms[f] = v
    }
    if (!visitorId && qs.get('rt_vid')) visitorId = qs.get('rt_vid')
  }

  // Separa o sufixo que alguns checkouts colam no fim das UTMs.
  for (const f of UTM_FIELDS) {
    if (!utms[f] || !utms[f]!.includes('::')) continue
    const part = splitUtmSuffix(utms[f]!)
    utms[f] = part.value || null
    clickIds.fbclid ||= part.fbclid
    visitorId ||= part.visitorId
  }

  // Campanha, conjunto e anuncio compactados em sck, xcod ou src.
  const xcod = roots.map((r) => r.xcod).find(Boolean)
  for (const code of [utms.sck, xcod, utms.src]) {
    const unpacked = unpackTrackingCode(code)
    if (!unpacked) continue
    visitorId ||= unpacked.visitorId
    for (const [key, value] of Object.entries(unpacked.utms)) utms[key] ||= value ?? null
  }

  const fbcRoot = roots.find((r) => typeof r.fbc === 'string')
  clickIds.fbclid ||= fbclidFromFbc(fbcRoot?.fbc)

  return { utms: utms as Utms, clickIds, visitorId: normalizeVisitorId(visitorId) }
}

/**
 * Status que quase todo gateway usa com o mesmo sentido. Cada adaptador espalha isto e acrescenta o que e so dele.
 * AUTHORIZED fica de fora de proposito: em cartao pode ser so pre-autorizacao, ainda sem captura.
 */
export const COMMON_STATUS: Record<string, OrderStatus> = {
  PAID: 'paid', APPROVED: 'paid', CONFIRMED: 'paid', SUCCEEDED: 'paid', SUCCESS: 'paid', CAPTURED: 'paid',
  PAYMENT_APPROVED: 'paid', PAID_OUT: 'paid', COMPLETED: 'paid', SETTLED: 'paid',
  PENDING: 'waiting_payment', WAITING_PAYMENT: 'waiting_payment', AWAITING_PAYMENT: 'waiting_payment', PENDING_PAYMENT: 'waiting_payment', PROCESSING: 'waiting_payment',
  REFUSED: 'refused', DECLINED: 'refused', FAILED: 'refused', REJECTED: 'refused', EXPIRED: 'refused',
  CANCELED: 'refused', CANCELLED: 'refused', VOIDED: 'refused',
  REFUNDED: 'refunded', REVERSED: 'refunded',
  CHARGEBACK: 'chargedback', CHARGEDBACK: 'chargedback', CHARGED_BACK: 'chargedback',
}

/** Ids distintos (texto) achados nos caminhos dados, na ordem. */
export function idsFrom(payload: any, paths: string[]): string[] {
  const out: string[] = []
  for (const path of paths) {
    const v = pick(payload, [path])
    if (v == null || typeof v === 'object') continue
    const id = String(v).trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

export function mapStatus(raw: string | undefined | null, table: Record<string, OrderStatus>): OrderStatus | null {
  if (!raw) return null
  const key = String(raw).trim().toUpperCase().replace(/[\s-]+/g, '_')
  return table[key] ?? null
}

const STATUS_PATHS = ['event', 'status', 'type', 'order_status', 'webhook_event_type', 'data.status', 'data.event', 'order.status', 'payment.status', 'data.purchase.status', 'data.payment.status']

/** Textos que parecem status/evento no payload, para registrar o que o painel nao soube ler. */
export function rawStatuses(payload: any): string[] {
  const out: string[] = []
  for (const path of STATUS_PATHS) {
    const v = pick(payload, [path])
    if (typeof v === 'string' || typeof v === 'number') {
      const t = String(v).trim()
      if (t && !out.includes(t)) out.push(t)
    }
  }
  return out
}
