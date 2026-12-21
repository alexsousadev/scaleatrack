import { normalizeVisitorId } from './attribution'
import type { Utms } from './utm'

export type ParsedCheckoutUrl = {
  platform?: string
  utms: Utms
  clickIds: { fbclid?: string | null; gclid?: string | null; ttclid?: string | null }
  visitorId: string | null
}

export type ParsedSaleDraft = {
  platform?: string
  externalId?: string
  status?: 'paid' | 'waiting_payment'
  productName?: string
  gross?: string
  net?: string
  fee?: string
  paymentMethod?: string
  installments?: string
  createdAtLocal?: string
  customerName?: string
  customerEmail?: string
  customerPhone?: string
  customerDoc?: string
  checkoutUrl?: string
}

function detectPlatformFromHost(host: string): string | undefined {
  const h = host.toLowerCase()
  if (h.includes('cakto')) return 'cakto'
  if (h.includes('hotmart')) return 'hotmart'
  if (h.includes('kiwify')) return 'kiwify'
  if (h.includes('wiap')) return 'wiapy'
  if (h.includes('lowify')) return 'lowify'
  if (h.includes('kirvano')) return 'kirvano'
  return undefined
}

export function parseCheckoutUrl(rawUrl: string): ParsedCheckoutUrl {
  const empty: ParsedCheckoutUrl = { utms: {}, clickIds: {}, visitorId: null }
  const clean = String(rawUrl || '').trim()
  if (!clean) return empty
  let u: URL
  try {
    u = new URL(clean)
  } catch {
    return empty
  }
  const qs = u.searchParams
  const utms: Record<string, string | null> = {}
  for (const key of ['src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const v = qs.get(key)?.trim()
    if (v) utms[key] = v
  }
  const clickIds: Record<string, string | null> = {}
  for (const key of ['fbclid', 'gclid', 'ttclid']) {
    const v = qs.get(key)?.trim()
    if (v) clickIds[key] = v
  }
  const visitorId = normalizeVisitorId(qs.get('rt_vid') || qs.get('visitor_id'))
  return {
    platform: detectPlatformFromHost(u.hostname),
    utms: utms as Utms,
    clickIds,
    visitorId,
  }
}

const KNOWN_LABELS = [
  'ID da venda',
  'Status',
  'E-mail de compra',
  'Tipo',
  'Valor líquido',
  'Produto',
  'Método de pagamento',
  'Origem',
  'Parcelas',
  'Recorrência',
  'URL do Checkout',
  'utm_source',
  'utm_campaign',
  'utm_medium',
  'utm_content',
  'utm_term',
  'utm_id',
  'sck',
  'src',
  'Data de criação',
  'Nome',
  'E-mail',
  'Celular',
  'Telefone',
  'CPF',
  'CNPJ',
  'IP',
  'Valor base do produto',
  'Desconto',
  'Valor Pago pelo Cliente',
  'Taxas da plataforma',
  'Taxa de parcelamento',
  'Divisão dos valores',
  'Seu recebimento',
  'Forma de pagamento',
  'Cartão',
  'Titular do cartão',
  'Bandeira',
]

function extractLabeledValue(raw: string, label: string, notFollowedBy?: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const lookahead = notFollowedBy ? `(?!${notFollowedBy})` : ''
  const re = new RegExp(`(?:^|[\\n\\r]|[0-9)-])${escaped}${lookahead}\\s*[:\\n\\r]+\\s*([^\\n\\r]+)`, 'i')
  const m = re.exec(raw)
  if (!m) return null
  return m[1].trim() || null
}

function moneyText(raw: string | null): string | undefined {
  if (!raw) return undefined
  const m = /(-?\d[\d.]*,\d{2}|-?\d+(?:\.\d{2})?)/.exec(raw)
  return m ? m[1] : undefined
}

function methodCode(raw: string | null): string | undefined {
  if (!raw) return undefined
  const s = raw.toLowerCase()
  if (s.includes('pix')) return 'pix'
  if (s.includes('cart') || s.includes('credit') || s.includes('card')) return 'credit_card'
  if (s.includes('boleto') || s.includes('slip')) return 'boleto'
  return undefined
}

function parseBrDateTime(raw: string | null): string | undefined {
  if (!raw) return undefined
  const m = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/.exec(raw)
  if (!m) return undefined
  return `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`
}

/**
 * Extrai os campos de uma venda copiada da tela da Cakto (lidando com rotulos colados
 * como "19/12/2026 12:35Nome" e "IP\n-Valor base do produto").
 */
export function parsePastedSaleText(rawText: string): ParsedSaleDraft {
  const text = String(rawText || '').replace(/\r\n/g, '\n')
  if (!text.trim()) return {}

  // Separa rotulos que o copy-paste da Cakto gruda no valor anterior.
  let normalized = text
  for (const lbl of KNOWN_LABELS) {
    const esc = lbl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    normalized = normalized.replace(new RegExp(`([^\\n])(${esc})(?=\\s*(?:[:\\n]|$))`, 'g'), '$1\n$2')
  }

  const checkoutMatch = /URL do Checkout[\s:\n]+(https?:\/\/\S+)/i.exec(normalized)
  const checkoutUrl = checkoutMatch ? checkoutMatch[1].trim() : undefined
  const parsedUrl = checkoutUrl ? parseCheckoutUrl(checkoutUrl) : undefined

  const statusRaw = (extractLabeledValue(normalized, 'Status') || '').toLowerCase()
  const status: 'paid' | 'waiting_payment' | undefined =
    statusRaw.includes('pago') || statusRaw.includes('paid') || statusRaw.includes('aprovad')
      ? 'paid'
      : statusRaw.includes('pendent') || statusRaw.includes('aguard') || statusRaw.includes('waiting')
        ? 'waiting_payment'
        : undefined

  const docRaw = extractLabeledValue(normalized, 'CPF') || extractLabeledValue(normalized, 'CNPJ')
  const instRaw = extractLabeledValue(normalized, 'Parcelas')
  const instMatch = instRaw ? /\d+/.exec(instRaw) : null

  return {
    platform: parsedUrl?.platform || 'cakto',
    externalId: extractLabeledValue(normalized, 'ID da venda') || undefined,
    status,
    productName: extractLabeledValue(normalized, 'Produto') || undefined,
    gross:
      moneyText(extractLabeledValue(normalized, 'Valor Pago pelo Cliente')) ||
      moneyText(extractLabeledValue(normalized, 'Valor base do produto')),
    net: moneyText(extractLabeledValue(normalized, 'Valor líquido')),
    fee: moneyText(extractLabeledValue(normalized, 'Taxas da plataforma')),
    paymentMethod: methodCode(extractLabeledValue(normalized, 'Método de pagamento')),
    installments: instMatch ? instMatch[0] : undefined,
    createdAtLocal: parseBrDateTime(extractLabeledValue(normalized, 'Data de criação')),
    customerName: extractLabeledValue(normalized, 'Nome') || undefined,
    customerEmail: extractLabeledValue(normalized, 'E-mail', '\\s+de\\s+compra') || undefined,
    customerPhone: (extractLabeledValue(normalized, 'Celular') || extractLabeledValue(normalized, 'Telefone') || '').replace(/[^\d+]/g, '') || undefined,
    customerDoc: docRaw ? docRaw.replace(/\D/g, '') : undefined,
    checkoutUrl,
  }
}
