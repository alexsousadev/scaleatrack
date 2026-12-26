import { createHash, createHmac, timingSafeEqual } from 'crypto'

/* Regras da recuperacao de vendas, sem banco: o que mandar, quando e com que texto. */

/** auto = o agendador manda sozinho; manual = so pelo botao na tela de pedidos; off = nada sai. */
export type RecoveryMode = 'auto' | 'manual' | 'off'
/** Idioma dos e-mails da oferta: auto = pela moeda/pais de quem comprou. */
export type OfferLang = 'auto' | 'pt' | 'es'
export type OfferRecovery = { mode: RecoveryMode; lang: OfferLang; discountUrl: string; discountLabel: string }

export type Lang = 'pt' | 'es'
export type Template = { subject: string; body: string; cta: string }
export type Templates = Record<Lang, Record<'1' | '2' | '3', Template>>
/** Variante B opcional de cada passo: assunto e/ou texto do desconto. Vazio = sem teste naquele campo. */
export type VariantB = { subject: string; discountLabel: string }
export type Variants = Record<Lang, Record<'1' | '2' | '3', VariantB>>
export const EMPTY_VARIANTS: Variants = { pt: { 1: { subject: '', discountLabel: '' }, 2: { subject: '', discountLabel: '' }, 3: { subject: '', discountLabel: '' } }, es: { 1: { subject: '', discountLabel: '' }, 2: { subject: '', discountLabel: '' }, 3: { subject: '', discountLabel: '' } } }
export const hasVariantB = (v: VariantB | undefined) => !!(v && (v.subject || v.discountLabel))
/** Sorteio 50/50 fixo por pedido: o mesmo pedido cai sempre na mesma variante, em todos os passos. */
export const abVariant = (orderId: string): 'A' | 'B' => (createHash('sha256').update(String(orderId)).digest()[0] % 2 === 0 ? 'A' : 'B')

/* Textos padrao. Variaveis: {nome} {produto} {desconto} {horas}. */
export const DEFAULT_TEMPLATES: Templates = {
  pt: {
    1: { subject: 'Seu pedido de {produto} está esperando o pagamento', cta: 'Concluir meu pagamento',
      body: 'Olá, {nome}!\n\nVimos que você começou a compra de {produto}, mas o pagamento ainda não foi confirmado. Se foi só um esquecimento, é rapidinho terminar:' },
    2: { subject: 'Ainda dá tempo de garantir {produto}', cta: 'Garantir meu acesso',
      body: 'Olá, {nome}!\n\nSeu pedido de {produto} continua em aberto. Muita gente deixa para depois e acaba esquecendo. Não deixe isso acontecer com você.' },
    3: { subject: '{desconto} em {produto}, só por pouco tempo', cta: 'Quero meu desconto',
      body: 'Olá, {nome}!\n\nPara você não ficar de fora, liberamos uma condição especial: {desconto} em {produto}. Ela vale só pelas próximas {horas} horas.' },
  },
  es: {
    1: { subject: 'Tu pedido de {produto} está esperando el pago', cta: 'Completar mi pago',
      body: '¡Hola, {nome}!\n\nVimos que empezaste la compra de {produto}, pero el pago aún no se confirmó. Si fue solo un olvido, terminarla es muy rápido:' },
    2: { subject: 'Todavía estás a tiempo de obtener {produto}', cta: 'Obtener mi acceso',
      body: '¡Hola, {nome}!\n\nTu pedido de {produto} sigue abierto. Mucha gente lo deja para después y se olvida. Que no te pase a ti.' },
    3: { subject: '{desconto} en {produto}, solo por poco tiempo', cta: 'Quiero mi descuento',
      body: '¡Hola, {nome}!\n\nPara que no te quedes afuera, liberamos una condición especial: {desconto} en {produto}. Vale solo por las próximas {horas} horas.' },
  },
}

function cleanTemplates(input: unknown): Templates {
  const root = asObject(input)
  const out = {} as Templates
  for (const lang of ['pt', 'es'] as Lang[]) {
    out[lang] = {} as Templates[Lang]
    for (const step of ['1', '2', '3'] as const) {
      const d = DEFAULT_TEMPLATES[lang][step], t = asObject(asObject(root[lang])[step])
      // Campo vazio volta ao padrao: nunca sai e-mail sem assunto ou sem botao.
      out[lang][step] = { subject: text(t.subject, 200) || d.subject, body: text(t.body, 3000) || d.body, cta: text(t.cta, 60) || d.cta }
    }
  }
  return out
}

function cleanVariants(input: unknown): Variants {
  const root = asObject(input)
  const out = {} as Variants
  for (const lang of ['pt', 'es'] as Lang[]) {
    out[lang] = {} as Variants[Lang]
    for (const step of ['1', '2', '3'] as const) { const v = asObject(asObject(root[lang])[step]); out[lang][step] = { subject: text(v.subject, 200), discountLabel: text(v.discountLabel, 40) } }
  }
  return out
}

export type RecoverySettings = {
  enabled: boolean
  /** Momento em que a recuperacao foi ligada pela primeira vez. Pedidos anteriores nunca recebem nada. */
  startedAt: string | null
  fromName: string
  fromEmail: string
  replyTo: string
  /** Horas depois do pedido para cada um dos 3 e-mails. */
  delays: [number, number, number]
  /** Horas que o desconto do 3o e-mail fica valendo, dito no texto. */
  discountHours: number
  offers: Record<string, OfferRecovery>
  templates: Templates
  variants: Variants
}

export const DEFAULT_RECOVERY: RecoverySettings = {
  enabled: false, startedAt: null, fromName: '', fromEmail: '', replyTo: '',
  delays: [1, 24, 48], discountHours: 24, offers: {}, templates: DEFAULT_TEMPLATES, variants: EMPTY_VARIANTS,
}

/* Sem imports locais: o teste carrega este arquivo sozinho. */
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const asObject = (v: unknown): Record<string, unknown> => (isObject(v) ? v : {})
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const url = (v: unknown) => { const s = text(v, 1000); return /^https?:\/\/\S+$/i.test(s) ? s : '' }
const email = (v: unknown) => { const s = text(v, 200); return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s) ? s : '' }
const hours = (v: unknown, def: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0.25 && n <= 168 ? n : def }

export function cleanRecovery(input: unknown, previous?: RecoverySettings | null): RecoverySettings {
  const i = asObject(input)
  const d = asArray(i.delays)
  let delays: [number, number, number] = [hours(d[0], 1), hours(d[1], 24), hours(d[2], 48)]
  if (!(delays[0] < delays[1] && delays[1] < delays[2])) delays = [...DEFAULT_RECOVERY.delays]
  const offers: Record<string, OfferRecovery> = {}
  for (const [id, o] of Object.entries(asObject(i.offers))) {
    if (!id || !isObject(o)) continue
    // Sem escolha feita, a oferta fica no manual: nada sai sozinho para produto real sem voce decidir.
    const mode: RecoveryMode = (['auto', 'manual', 'off'] as unknown[]).includes(o.mode) ? (o.mode as RecoveryMode) : o.enabled === false ? 'off' : 'manual'
    offers[id.slice(0, 64)] = { mode, lang: o.lang === 'pt' || o.lang === 'es' ? o.lang : 'auto', discountUrl: url(o.discountUrl), discountLabel: text(o.discountLabel, 40) }
  }
  const enabled = i.enabled === true
  // A data de inicio so e marcada uma vez e nunca volta: desligar e ligar de novo nao alcanca pedidos antigos.
  const startedAt = previous?.startedAt ?? (typeof i.startedAt === 'string' && !Number.isNaN(Date.parse(i.startedAt)) ? i.startedAt : null)
  return {
    enabled,
    startedAt: startedAt ?? (enabled ? new Date().toISOString() : null),
    fromName: text(i.fromName, 80), fromEmail: email(i.fromEmail), replyTo: email(i.replyTo),
    delays, discountHours: Math.round(hours(i.discountHours, 24)), offers, templates: cleanTemplates(i.templates), variants: cleanVariants(i.variants),
  }
}

/** Fuso de quem compra, pelo pais. Sem pais, o do Brasil. */
const ZONES: Record<string, string> = {
  BR: 'America/Sao_Paulo', PT: 'Europe/Lisbon', ES: 'Europe/Madrid', AO: 'Africa/Luanda', MZ: 'Africa/Maputo',
  MX: 'America/Mexico_City', AR: 'America/Argentina/Buenos_Aires', CO: 'America/Bogota', CL: 'America/Santiago',
  PE: 'America/Lima', UY: 'America/Montevideo', PY: 'America/Asuncion', BO: 'America/La_Paz', EC: 'America/Guayaquil',
  VE: 'America/Caracas', GT: 'America/Guatemala', CR: 'America/Costa_Rica', PA: 'America/Panama', DO: 'America/Santo_Domingo',
  HN: 'America/Tegucigalpa', SV: 'America/El_Salvador', NI: 'America/Managua', PR: 'America/Puerto_Rico', US: 'America/New_York',
}
export const zoneOf = (country: string | null | undefined) => ZONES[String(country || '').toUpperCase()] ?? ZONES.BR

export function localHour(country: string | null | undefined, now: Date) {
  const h = new Intl.DateTimeFormat('en-US', { timeZone: zoneOf(country), hour: 'numeric', hourCycle: 'h23' }).format(now)
  return Number(h) % 24
}

/** Nada de e-mail de madrugada: so das 8h as 21h no horario de quem comprou. */
export const canSendNow = (country: string | null | undefined, now: Date) => { const h = localHour(country, now); return h >= 8 && h < 21 }

const PT_COUNTRIES = ['BR', 'PT', 'AO', 'MZ', 'CV']
/** Moedas de paises de lingua espanhola: quem paga nelas le espanhol. */
const ES_CURRENCIES = ['MXN', 'COP', 'CLP', 'ARS', 'PEN', 'UYU', 'PYG', 'BOB', 'GTQ', 'CRC', 'DOP', 'HNL', 'NIO', 'PAB', 'VES']

/** Moedas citadas no pedido da plataforma (ex.: a Hotmart guarda o preco pago em MXN e o da oferta em USD). */
export function rawCurrencies(raw: unknown): string[] {
  const found: string[] = []
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 6 || v == null) return
    if (typeof v === 'string') { if (/currency/i.test(key) && /^[A-Z]{3}$/.test(v.trim())) found.push(v.trim()); return }
    if (typeof v === 'object') for (const [k, c] of Object.entries(v)) walk(c, k, depth + 1)
  }
  let data = raw
  if (typeof raw === 'string') { try { data = JSON.parse(raw) } catch { data = null } }
  walk(data, '', 0)
  return [...new Set(found)]
}

/**
 * Idioma do e-mail. A moeda em que a pessoa pagou vale mais que o pais: a Hotmart, por exemplo,
 * manda o pais da conta (BR) mesmo quando o checkout foi feito no Mexico em pesos.
 */
export function detectLang(o: { country?: string | null; currency?: string | null; raw?: unknown }, offerLang: OfferLang = 'auto'): { lang: Lang; why: string } {
  if (offerLang === 'pt' || offerLang === 'es') return { lang: offerLang, why: 'definido na oferta' }
  const paid = rawCurrencies(o.raw).find((c) => ES_CURRENCIES.includes(c))
  if (paid) return { lang: 'es', why: `pago em ${paid}` }
  const c = String(o.country || '').toUpperCase()
  if (c && !PT_COUNTRIES.includes(c) && c !== 'US') return { lang: 'es', why: `país ${c}` }
  if (o.currency && ES_CURRENCIES.includes(o.currency)) return { lang: 'es', why: `moeda ${o.currency}` }
  return { lang: 'pt', why: c ? `país ${c}` : 'padrão' }
}

/** Pedido velho demais para lembrar. */
export const MAX_AGE_HOURS = 7 * 24

/**
 * Qual e-mail mandar agora (1, 2 ou 3), ou nenhum. Se o agendador ficou parado e varios venceram,
 * manda so o mais recente: ninguem recebe dois lembretes seguidos.
 */
export function dueStep(createdAt: string, now: Date, sent: number[], delays: [number, number, number], hasDiscount: boolean): number | null {
  const age = (now.getTime() - Date.parse(createdAt)) / 3600e3
  if (!Number.isFinite(age) || age < 0 || age > MAX_AGE_HOURS) return null
  const steps = hasDiscount ? [1, 2, 3] : [1, 2]
  const passed = steps.filter((s) => age >= delays[s - 1])
  if (!passed.length) return null
  const step = Math.max(...passed)
  return sent.some((s) => s >= step) ? null : step
}

/** Link do boleto/Pix e codigo copia-e-cola, procurando pelo nome dos campos que cada plataforma usa. */
export type PaymentInfo = { paymentUrl: string | null; pixUrl: string | null; pixCode: string | null; barcode: string | null }

/** Comprovante (boleto/OXXO), pagina do Pix, codigo Pix e codigo de barras, pelo nome dos campos que cada plataforma usa. */
export function paymentInfo(raw: unknown): PaymentInfo {
  const out: PaymentInfo = { paymentUrl: null, pixUrl: null, pixCode: null, barcode: null }
  const seen = new Set<unknown>()
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 8 || v == null) return
    // Dados do comprador e rastreamento vem de fora: nunca servem de codigo Pix ou link de pagamento.
    if (/^(buyer|customer|client|cliente|comprador|tracking|utm.*|origin|address|endereco)$/i.test(key)) return
    if (typeof v === 'string') {
      const k = key.toLowerCase()
      const s = v.trim()
      if (/^https?:\/\//i.test(s)) {
        // Hotmart: pix_qrcode e a pagina do Pix; billet_url e o comprovante (boleto ou OXXO).
        if (!out.pixUrl && /(pix|qr_?code)/.test(k)) out.pixUrl = s
        else if (!out.paymentUrl && /(boleto|billet|bank_?slip|ticket|payment_?(url|link)|checkout_?url|invoice_?url|voucher|print)/.test(k)) out.paymentUrl = s
      }
      else if (!out.pixCode && /(pix|qr_?code|emv|copia|brcode|payload)/.test(k) && /^000201/.test(s) && s.length > 50) out.pixCode = s
      else if (!out.barcode && /(barcode|digitable|linha|line|codigo_?barras|reference|referencia)/.test(k) && /^[\d .]{14,}$/.test(s)) out.barcode = s
      return
    }
    if (typeof v !== 'object' || seen.has(v)) return
    seen.add(v)
    for (const [k, child] of Object.entries(v)) walk(child, k, depth + 1)
  }
  let data = raw
  if (typeof raw === 'string') { try { data = JSON.parse(raw) } catch { data = null } }
  walk(data, '', 0)
  return out
}

/**
 * Tipo do meio de pagamento, pelo nome que a plataforma manda.
 * voucher = boleto/OXXO/dinheiro: o comprovante gerado vale dias. online = debito no banco (PSE, Webpay): vence na hora.
 */
export type MethodKind = 'pix' | 'voucher' | 'online' | 'card' | 'other'
export function methodKind(method: string | null | undefined): MethodKind {
  const m = String(method || '').toLowerCase()
  if (!m) return 'other'
  if (/pix/.test(m)) return 'pix'
  if (/boleto|billet|slip|cash|oxxo|ticket|efecty|baloto|pago_?efectivo|pagoefectivo|spei|voucher|rapipago|pago_?facil|abitab|redpagos|servipag|sencillito|multicaja|seven_?eleven/.test(m)) return 'voucher'
  if (/credit|card|cartao|tarjeta/.test(m)) return 'card'
  if (/pse|webpay|khipu|online|bank_?debit|debit|debito|nequi|yape|plin|wallet|mercado_?pago|paypal|picpay|transfer|bank/.test(m)) return 'online'
  return 'other'
}
export const isVoucher = (method: string | null | undefined) => methodKind(method) === 'voucher'

export const KIND_LABEL: Record<MethodKind, string> = { pix: 'Pix', voucher: 'Comprovante (boleto/dinheiro)', online: 'Débito online', card: 'Cartão', other: 'Outro' }

/** Situacao do Pix gerado, lida do proprio codigo (padrao do Banco Central). */
export type PixState = 'valid' | 'expired' | 'unknown'

/**
 * Para onde o clique no botao do lembrete leva, decidido na hora do clique.
 * pix = mostrar a pagina com QR Code e copia-e-cola do Pix ja gerado.
 */
export function clickTarget(i: { step: number; kind: MethodKind; paymentUrl: string | null; pixUrl: string | null; pixCode: string | null; pixState: PixState; checkout: string; discountUrl: string }):
  { type: 'redirect'; url: string } | { type: 'pix' } | { type: 'none' } {
  const go = (url: string | null | undefined) => (url ? { type: 'redirect' as const, url } : { type: 'none' as const })
  if (i.step === 3) return go(i.discountUrl || i.checkout)
  if (i.kind === 'voucher') return go(i.paymentUrl || i.checkout)
  if (i.kind === 'pix') {
    if (i.pixState === 'expired') return go(i.checkout || i.pixUrl)
    if (i.pixCode) return { type: 'pix' }
    return go(i.pixUrl || i.checkout)
  }
  // Debito online e cartao vencem na hora: so o checkout resolve.
  return go(i.checkout || (i.kind === 'other' ? i.paymentUrl : null))
}

/** Destino quando nao da para usar o link inteligente (previa e fallback). */
export function reminderLink(step: number, method: string | null | undefined, paymentUrl: string | null, checkout: string, discountUrl: string, pixUrl: string | null = null) {
  const t = clickTarget({ step, kind: methodKind(method), paymentUrl, pixUrl, pixCode: null, pixState: step === 1 ? 'unknown' : 'expired', checkout, discountUrl })
  return t.type === 'redirect' ? t.url : ''
}

/* Pix dinamico: o codigo traz o endereco (tag 26, subcampo 25) onde o banco publica criacao e validade. */
function tlv(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  let i = 0
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2), len = Number(s.slice(i + 2, i + 4))
    if (!Number.isFinite(len)) break
    out[id] = s.slice(i + 4, i + 4 + len)
    i += 4 + len
  }
  return out
}
export function pixLocation(code: string): string | null {
  for (const id of ['26', '27', '28', '29', '30']) {
    const sub = tlv(tlv(code)[id] || '')
    if (/br\.gov\.bcb\.pix/i.test(sub['00'] || '') && sub['25']) return sub['25']
  }
  return null
}
/** Le o JWS que o banco devolve no endereco do Pix e diz se ainda vale. */
export function pixStateFromJws(jws: string, now = new Date()): PixState {
  try {
    const part = jws.trim().split('.')[1]
    const p = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    if (/CONCLUIDA|REMOVIDA/i.test(String(p.status || ''))) return 'expired'
    const c = p.calendario || {}
    if (c.criacao && c.expiracao) return Date.parse(c.criacao) + Number(c.expiracao) * 1000 > now.getTime() ? 'valid' : 'expired'
    if (c.dataDeVencimento) {
      const end = Date.parse(`${c.dataDeVencimento}T23:59:59-03:00`) + Number(c.validadeAposVencimento || 0) * 86400e3
      return end > now.getTime() ? 'valid' : 'expired'
    }
    return 'unknown'
  } catch { return 'unknown' }
}

/* Descadastro: o link leva o e-mail assinado, sem precisar guardar token. */
export function optoutToken(address: string, secret: string) {
  return createHmac('sha256', secret).update(address.trim().toLowerCase()).digest('base64url').slice(0, 32)
}
export function validOptout(address: string, token: string, secret: string) {
  const a = Buffer.from(optoutToken(address, secret)), b = Buffer.from(String(token))
  return a.length === b.length && timingSafeEqual(a, b)
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export type EmailInput = {
  step: 1 | 2 | 3
  lang: Lang
  name: string | null
  product: string
  method: string | null
  link: string
  pixCode?: string | null
  barcode?: string | null
  discountLabel?: string
  discountHours?: number
  optoutUrl: string
  sender: string
  templates?: Templates
  variants?: Variants
  variant?: 'A' | 'B'
}

/* Partes fixas, fora do texto editavel. */
const FIXED = {
  pt: { pix: 'Ou copie o código Pix abaixo e cole no app do seu banco:', bar: 'Ou pague com este código:', ignore: 'Se você já pagou, pode ignorar esta mensagem.', out: 'Não quer mais receber estes avisos?', outLink: 'Clique aqui' },
  es: { pix: 'O copia el código Pix y pégalo en la app de tu banco:', bar: 'O paga con esta referencia:', ignore: 'Si ya pagaste, puedes ignorar este mensaje.', out: '¿No quieres recibir más estos avisos?', outLink: 'Haz clic aquí' },
}

/** Troca as variaveis. Sem nome, "Ola, {nome}!" vira "Ola!". */
export function fillTemplate(tpl: string, v: { nome: string; produto: string; desconto: string; horas: string }) {
  let out = tpl
  if (!v.nome) out = out.replace(/,?\s*\{nome\}/g, '')
  return out.replace(/\{(nome|produto|desconto|horas)\}/g, (_, k: keyof typeof v) => v[k])
}

export function buildEmail(i: EmailInput): { subject: string; html: string; text: string } {
  const t = FIXED[i.lang]
  const tpl = (i.templates ?? DEFAULT_TEMPLATES)[i.lang][String(i.step) as '1' | '2' | '3']
  const b = i.variant === 'B' ? i.variants?.[i.lang]?.[String(i.step) as '1' | '2' | '3'] : undefined
  const vars = { nome: (i.name || '').trim().split(/\s+/)[0] || '', produto: i.product, desconto: b?.discountLabel || i.discountLabel || (i.lang === 'es' ? 'Descuento especial' : 'Desconto especial'), horas: String(i.discountHours ?? 24) }
  const subject = fillTemplate(b?.subject || tpl.subject, vars).replace(/\s+/g, ' ').trim()
  const bodyText = fillTemplate(tpl.body, vars).trim()
  const cta = fillTemplate(tpl.cta, vars)
  const paragraphs = bodyText.split(/\n\s*\n/).map((para) => `<p style="margin:0 0 14px">${esc(para).replace(/\n/g, '<br>')}</p>`).join('')

  const extra = i.step === 1 && i.pixCode
    ? `<p style="margin:20px 0 6px">${t.pix}</p><p style="font-family:monospace;font-size:12px;word-break:break-all;background:#f4f4f5;padding:10px;border-radius:8px">${esc(i.pixCode)}</p>`
    : i.step !== 3 && i.barcode
      ? `<p style="margin:20px 0 6px">${t.bar}</p><p style="font-family:monospace;font-size:13px;background:#f4f4f5;padding:10px;border-radius:8px">${esc(i.barcode)}</p>`
      : ''
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<div style="max-width:520px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border-radius:12px;padding:28px 24px;line-height:1.55;font-size:15px">
${paragraphs}
<p style="margin:24px 0;text-align:center"><a href="${esc(i.link)}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:8px">${esc(cta)}</a></p>
${extra}<p style="color:#71717a;font-size:13px;margin-top:24px">${t.ignore}</p><p style="margin-top:20px">${esc(i.sender)}</p></div>
<p style="color:#a1a1aa;font-size:12px;text-align:center;margin-top:16px">${t.out} <a href="${esc(i.optoutUrl)}" style="color:#a1a1aa">${t.outLink}</a></p></div></body></html>`
  const plain = [bodyText, `${cta}: ${i.link}`, i.step === 1 && i.pixCode ? `Pix: ${i.pixCode}` : '', i.step !== 3 && i.barcode ? i.barcode : '', t.ignore, i.sender, `${t.out} ${i.optoutUrl}`]
    .filter(Boolean).join('\n\n')
  return { subject, html, text: plain }
}
