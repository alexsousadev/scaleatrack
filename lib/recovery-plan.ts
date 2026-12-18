import { createHmac, timingSafeEqual } from 'crypto'

/* Regras da recuperacao de vendas, sem banco: o que mandar, quando e com que texto. */

/** auto = o agendador manda sozinho; manual = so pelo botao na tela de pedidos; off = nada sai. */
export type RecoveryMode = 'auto' | 'manual' | 'off'
export type OfferRecovery = { mode: RecoveryMode; accessUrl: string; discountUrl: string; discountLabel: string }

export type RecoverySettings = {
  enabled: boolean
  accessEmail: boolean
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
}

export const DEFAULT_RECOVERY: RecoverySettings = {
  enabled: false, accessEmail: true, startedAt: null, fromName: '', fromEmail: '', replyTo: '',
  delays: [1, 24, 48], discountHours: 24, offers: {},
}

const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const url = (v: unknown) => { const s = text(v, 1000); return /^https?:\/\/\S+$/i.test(s) ? s : '' }
const email = (v: unknown) => { const s = text(v, 200); return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s) ? s : '' }
const hours = (v: unknown, def: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0.25 && n <= 168 ? n : def }

export function cleanRecovery(input: any, previous?: RecoverySettings | null): RecoverySettings {
  const i = input && typeof input === 'object' ? input : {}
  const d = Array.isArray(i.delays) ? i.delays : []
  let delays: [number, number, number] = [hours(d[0], 1), hours(d[1], 24), hours(d[2], 48)]
  if (!(delays[0] < delays[1] && delays[1] < delays[2])) delays = [...DEFAULT_RECOVERY.delays]
  const offers: Record<string, OfferRecovery> = {}
  for (const [id, o] of Object.entries<any>(i.offers && typeof i.offers === 'object' ? i.offers : {})) {
    if (!id || !o || typeof o !== 'object') continue
    // Sem escolha feita, a oferta fica no manual: nada sai sozinho para produto real sem voce decidir.
    const mode: RecoveryMode = ['auto', 'manual', 'off'].includes(o.mode) ? o.mode : o.enabled === false ? 'off' : 'manual'
    offers[id.slice(0, 64)] = { mode, accessUrl: url(o.accessUrl), discountUrl: url(o.discountUrl), discountLabel: text(o.discountLabel, 40) }
  }
  const enabled = i.enabled === true
  // A data de inicio so e marcada uma vez e nunca volta: desligar e ligar de novo nao alcanca pedidos antigos.
  const startedAt = previous?.startedAt ?? (typeof i.startedAt === 'string' && !Number.isNaN(Date.parse(i.startedAt)) ? i.startedAt : null)
  return {
    enabled, accessEmail: i.accessEmail !== false,
    startedAt: startedAt ?? (enabled ? new Date().toISOString() : null),
    fromName: text(i.fromName, 80), fromEmail: email(i.fromEmail), replyTo: email(i.replyTo),
    delays, discountHours: Math.round(hours(i.discountHours, 24)), offers,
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

export type Lang = 'pt' | 'es'
export const langOf = (country: string | null | undefined, currency?: string | null): Lang => {
  const c = String(country || '').toUpperCase()
  if (['BR', 'PT', 'AO', 'MZ', 'CV'].includes(c)) return 'pt'
  if (c) return 'es'
  return !currency || currency === 'BRL' ? 'pt' : 'es'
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
export function paymentInfo(raw: unknown): { paymentUrl: string | null; pixCode: string | null; barcode: string | null } {
  let paymentUrl: string | null = null, pixCode: string | null = null, barcode: string | null = null
  const seen = new Set<unknown>()
  const walk = (v: any, key: string, depth: number) => {
    if (depth > 8 || v == null) return
    if (typeof v === 'string') {
      const k = key.toLowerCase()
      const s = v.trim()
      if (!paymentUrl && /^https?:\/\//i.test(s) && /(boleto|billet|bank_?slip|ticket|payment_?(url|link)|pix_?(url|link)|checkout_?url|invoice_?url|voucher)/.test(k)) paymentUrl = s
      else if (!pixCode && /^000201/.test(s) && s.length > 50) pixCode = s
      else if (!barcode && /(barcode|digitable|linha|line|codigo_?barras)/.test(k) && /^[\d .]{40,}$/.test(s)) barcode = s
      return
    }
    if (typeof v !== 'object' || seen.has(v)) return
    seen.add(v)
    for (const [k, child] of Object.entries(v)) walk(child, k, depth + 1)
  }
  let data = raw
  if (typeof raw === 'string') { try { data = JSON.parse(raw) } catch { data = null } }
  walk(data, '', 0)
  return { paymentUrl, pixCode, barcode }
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
  step: 1 | 2 | 3 | 'access'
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
}

const T = {
  pt: {
    hi: (n: string) => (n ? `Olá, ${n}!` : 'Olá!'),
    s1: (p: string) => `Seu pedido de ${p} está esperando o pagamento`,
    b1: (p: string, m: string) => `Vimos que você começou a compra de <b>${p}</b>${m}, mas o pagamento ainda não foi confirmado. Se foi só um esquecimento, é rapidinho terminar:`,
    s2: (p: string) => `Ainda dá tempo de garantir ${p}`,
    b2: (p: string) => `Seu pedido de <b>${p}</b> continua em aberto. Muita gente deixa para depois e acaba esquecendo — não deixe isso acontecer com você.`,
    s3: (p: string, d: string) => `${d || 'Desconto especial'} em ${p} — só por pouco tempo`,
    b3: (p: string, d: string, h: number) => `Para você não ficar de fora, liberamos uma condição especial: <b>${d || 'um desconto'}</b> em <b>${p}</b>. Ela vale só pelas próximas <b>${h} horas</b>.`,
    cta: ['Concluir meu pagamento', 'Garantir meu acesso', 'Quero meu desconto'],
    pix: 'Ou copie o código Pix abaixo e cole no app do seu banco:',
    bar: 'Ou pague o boleto com esta linha digitável:',
    sA: (p: string) => `Seu acesso a ${p} chegou`,
    bA: (p: string) => `Obrigado pela compra! Seu acesso a <b>${p}</b> já está liberado. Guarde este e-mail para entrar sempre que quiser:`,
    ctaA: 'Acessar agora',
    ignore: 'Se você já pagou, pode ignorar esta mensagem.',
    out: 'Não quer mais receber estes avisos?', outLink: 'Clique aqui',
    by: { pix: ' via Pix', boleto: ' via boleto' } as Record<string, string>,
  },
  es: {
    hi: (n: string) => (n ? `¡Hola, ${n}!` : '¡Hola!'),
    s1: (p: string) => `Tu pedido de ${p} está esperando el pago`,
    b1: (p: string, m: string) => `Vimos que empezaste la compra de <b>${p}</b>${m}, pero el pago aún no se confirmó. Si fue solo un olvido, terminarla es muy rápido:`,
    s2: (p: string) => `Todavía estás a tiempo de obtener ${p}`,
    b2: (p: string) => `Tu pedido de <b>${p}</b> sigue abierto. Mucha gente lo deja para después y se olvida — que no te pase a ti.`,
    s3: (p: string, d: string) => `${d || 'Descuento especial'} en ${p} — solo por poco tiempo`,
    b3: (p: string, d: string, h: number) => `Para que no te quedes afuera, liberamos una condición especial: <b>${d || 'un descuento'}</b> en <b>${p}</b>. Vale solo por las próximas <b>${h} horas</b>.`,
    cta: ['Completar mi pago', 'Obtener mi acceso', 'Quiero mi descuento'],
    pix: 'O copia el código Pix y pégalo en la app de tu banco:',
    bar: 'O paga con este código de barras:',
    sA: (p: string) => `Tu acceso a ${p} ya está listo`,
    bA: (p: string) => `¡Gracias por tu compra! Tu acceso a <b>${p}</b> ya está liberado. Guarda este correo para entrar cuando quieras:`,
    ctaA: 'Acceder ahora',
    ignore: 'Si ya pagaste, puedes ignorar este mensaje.',
    out: '¿No quieres recibir más estos avisos?', outLink: 'Haz clic aquí',
    by: { boleto: ' con boleto', ticket: ' en efectivo' } as Record<string, string>,
  },
}

export function buildEmail(i: EmailInput): { subject: string; html: string; text: string } {
  const t = T[i.lang]
  const first = esc((i.name || '').trim().split(/\s+/)[0] || '')
  const p = esc(i.product)
  const d = esc(i.discountLabel || '')
  let subject: string, body: string, cta: string
  if (i.step === 'access') { subject = t.sA(i.product); body = t.bA(p); cta = t.ctaA }
  else if (i.step === 1) { subject = t.s1(i.product); body = t.b1(p, t.by[String(i.method)] ?? ''); cta = t.cta[0] }
  else if (i.step === 2) { subject = t.s2(i.product); body = t.b2(p); cta = t.cta[1] }
  else { subject = t.s3(i.product, i.discountLabel || ''); body = t.b3(p, d, i.discountHours ?? 24); cta = t.cta[2] }

  const extra = i.step === 1 && i.pixCode
    ? `<p style="margin:20px 0 6px">${t.pix}</p><p style="font-family:monospace;font-size:12px;word-break:break-all;background:#f4f4f5;padding:10px;border-radius:8px">${esc(i.pixCode)}</p>`
    : i.step !== 'access' && i.step !== 3 && i.barcode
      ? `<p style="margin:20px 0 6px">${t.bar}</p><p style="font-family:monospace;font-size:13px;background:#f4f4f5;padding:10px;border-radius:8px">${esc(i.barcode)}</p>`
      : ''
  const footer = i.step === 'access' ? '' : `<p style="color:#71717a;font-size:13px;margin-top:24px">${t.ignore}</p>`
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<div style="max-width:520px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border-radius:12px;padding:28px 24px;line-height:1.55;font-size:15px">
<p style="margin:0 0 14px;font-size:17px"><b>${t.hi(first)}</b></p><p style="margin:0">${body}</p>
<p style="margin:24px 0;text-align:center"><a href="${esc(i.link)}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:8px">${cta}</a></p>
${extra}${footer}<p style="margin-top:20px">${esc(i.sender)}</p></div>
<p style="color:#a1a1aa;font-size:12px;text-align:center;margin-top:16px">${t.out} <a href="${esc(i.optoutUrl)}" style="color:#a1a1aa">${t.outLink}</a></p></div></body></html>`
  const plain = [t.hi(first), body.replace(/<[^>]+>/g, ''), `${cta}: ${i.link}`, i.step === 1 && i.pixCode ? `Pix: ${i.pixCode}` : '', i.step === 'access' ? '' : t.ignore, i.sender, `${t.out} ${i.optoutUrl}`]
    .filter(Boolean).join('\n\n')
  return { subject, html, text: plain }
}
