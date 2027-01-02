import { createHmac, timingSafeEqual } from 'crypto'
import { errMessage } from '../errors'
import { typedRows, type DbRow } from '../db/query'
import { lookup } from 'dns/promises'
import { isIP } from 'net'
import { parseBase } from '../orders/integration-url'
import { db, initDb } from '../db'
import { listOffers, offerOfProduct, type Offer } from '../offers/offer-config'
import {
  abVariant, buildEmail, canSendNow, hasVariantB, cleanRecovery, clickTarget, detectLang, dueStep, isVoucher, MAX_AGE_HOURS, methodKind, pixLocation, pixStateFromJws, reminderLink, KIND_LABEL, optoutToken, paymentInfo, validOptout,
  type PixState, type RecoverySettings,
} from './recovery-plan'

/* Recuperacao de vendas pendentes por e-mail (Resend). So lembra quem nao pagou; nao entrega produto. */

const MAX_SENDS_PER_RUN = 60

export async function getRecovery(): Promise<RecoverySettings> {
  await initDb()
  const r = await db.execute(`SELECT value FROM settings WHERE key = 'recovery'`)
  try { return cleanRecovery(JSON.parse(String((r.rows[0] as DbRow)?.value || '{}'))) } catch { return cleanRecovery({}) }
}

export async function saveRecovery(input: unknown) {
  const settings = cleanRecovery(input, await getRecovery())
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES ('recovery', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    args: [JSON.stringify(settings)],
  })
  return settings
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const privateV4 = (a: number, b: number) =>
  a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
  (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224

/** Expande qualquer IPv6 (incluindo :: e sufixo IPv4 embutido) em 8 grupos de 16 bits. */
function parseIpv6Groups(ip: string): number[] | null {
  let s = ip.trim().toLowerCase()
  const zoneIdx = s.indexOf('%')
  if (zoneIdx !== -1) s = s.slice(0, zoneIdx)
  const lastColon = s.lastIndexOf(':')
  if (lastColon !== -1 && isIP(s.slice(lastColon + 1)) === 4) {
    const [a, b, c, d] = s.slice(lastColon + 1).split('.').map(Number)
    s = `${s.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - left.length - right.length
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null
  const parts = halves.length === 2 ? [...left, ...Array(missing).fill('0'), ...right] : left
  if (parts.length !== 8) return null
  const groups: number[] = []
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(p)) return null
    groups.push(parseInt(p, 16))
  }
  return groups
}

/** IP de rede interna, loopback, link-local ou metadata: o servidor nunca deve falar com eles por conta de dado externo. */
export function privateIp(ip: string) {
  const v = ip.trim().toLowerCase()
  const family = isIP(v)
  if (family === 4) {
    const [a, b] = v.split('.').map(Number)
    return privateV4(a, b)
  }
  if (family === 6) {
    const g = parseIpv6Groups(v)
    if (!g) return true
    // Permite apenas unicast global (2000::/3), bloqueando 6to4, documentacao e Teredo.
    if ((g[0] & 0xe000) !== 0x2000) return true
    if (g[0] === 0x2002) return true
    if (g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] === 0x0000)) return true
    return false
  }
  return true
}

export async function publicHost(host: string) {
  try {
    const all = await lookup(host, { all: true })
    return all.length > 0 && all.every((a) => !privateIp(a.address))
  } catch { return false }
}

const secret = () => process.env.RECOVERY_SECRET || process.env.CRON_SECRET || process.env.PANEL_PASSWORD || ''
const baseUrl = (origin: string) => (parseBase(process.env.APP_URL)?.origin || origin).replace(/\/$/, '')
/* Link inteligente: o botao do e-mail passa pela ScaleTrack, que decide o destino na hora do clique. */
const linkSig = (orderId: string) => createHmac('sha256', secret()).update(`pagar:${orderId}`).digest('base64url').slice(0, 16)
export const smartUrl = (origin: string, orderId: string, step: number) => `${baseUrl(origin)}/pagar/${orderId}-${linkSig(orderId)}?p=${step}`
function openToken(token: string) {
  const t = String(token), cut = t.indexOf('-')
  const id = t.slice(0, cut), sig = t.slice(cut + 1)
  if (cut < 1 || !sig || !secret() || !safeEqual(sig, linkSig(id))) return null
  return id
}

export const optoutUrl = (origin: string, address: string) =>
  `${baseUrl(origin)}/api/recovery/unsubscribe?e=${encodeURIComponent(address)}&t=${optoutToken(address, secret())}`

export async function optOut(address: string, token: string) {
  if (!secret() || !validOptout(address, token, secret())) return false
  await initDb()
  await db.execute({ sql: `INSERT INTO email_optouts (email) VALUES (?) ON CONFLICT (email) DO NOTHING`, args: [address.trim().toLowerCase()] })
  return true
}

export const emailReady = (s: RecoverySettings) => !!process.env.RESEND_API_KEY && !!s.fromEmail

async function sendEmail(s: RecoverySettings, to: string, key: string, mail: { subject: string; html: string; text: string }, unsubscribe: string) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      // A Resend descarta um segundo envio com a mesma chave: tentar de novo nunca duplica o e-mail.
      'Idempotency-Key': key,
    },
    body: JSON.stringify({
      from: s.fromName ? `${s.fromName} <${s.fromEmail}>` : s.fromEmail,
      to: [to],
      reply_to: s.replyTo || undefined,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }),
  })
  const j = (await res.json().catch(() => ({}))) as { message?: string; name?: string; id?: string }
  if (!res.ok) throw new Error(`Resend ${res.status}: ${j?.message || j?.name || 'erro'}`)
  return String(j?.id || '')
}

/** Reserva o passo antes de mandar: duas execucoes ao mesmo tempo nao mandam o mesmo e-mail. */
async function sendOnce(o: RecoveryOrder, step: number, s: RecoverySettings, mail: { subject: string; html: string; text: string }, unsubscribe: string, variant: 'A' | 'B' = 'A') {
  const reserved = await db.execute({
    sql: `INSERT INTO recovery_emails (order_id, step, dashboard_id, email, variant) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    args: [o.id, step, o.dashboard_id, o.email, variant],
  })
  if (!reserved.rowsAffected) return false
  try {
    const id = await sendEmail(s, o.email, `${o.id}-${step}`, mail, unsubscribe)
    await db.execute({ sql: `UPDATE recovery_emails SET status = 'sent', provider_id = ? WHERE order_id = ? AND step = ?`, args: [id, o.id, step] })
    return true
  } catch (e) {
    // Falhou: libera o passo para a proxima rodada tentar de novo.
    await db.execute({ sql: `DELETE FROM recovery_emails WHERE order_id = ? AND step = ? AND status = 'sending'`, args: [o.id, step] })
    throw e
  }
}

/** Reenvio pedido no painel: manda de novo um passo ja enviado e atualiza a data dele. */
async function resend(o: RecoveryOrder, step: number, s: RecoverySettings, mail: { subject: string; html: string; text: string }, unsubscribe: string, variant: 'A' | 'B' = 'A') {
  // Chave nova a cada reenvio: com a mesma, a Resend descartaria o e-mail como repetido.
  const id = await sendEmail(s, o.email, `${o.id}-${step}-${Date.now()}`, mail, unsubscribe)
  await db.execute({
    sql: `INSERT INTO recovery_emails (order_id, step, dashboard_id, email, status, provider_id, variant) VALUES (?, ?, ?, ?, 'sent', ?, ?)
          ON CONFLICT (order_id, step) DO UPDATE SET status = 'sent', provider_id = excluded.provider_id, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    args: [o.id, step, o.dashboard_id, o.email, id, variant],
  })
}

const ORDER_FIELDS = `o.id, o.dashboard_id, o.payment_method, o.customer_name, lower(trim(o.customer_email)) AS email, o.customer_country,
  o.currency, o.created_at, o.raw,
  (SELECT group_concat(step) FROM recovery_emails r WHERE r.order_id = o.id) AS sent,
  (SELECT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.is_bump LIMIT 1) AS product`

type RecoveryOrder = { status?: string; gross_cents?: number; phone?: string | null; id: string; dashboard_id: string; payment_method: string | null; customer_name: string | null; email: string; customer_country: string | null; currency: string; created_at: string; raw: string | null; sent: string | null; product: string | null }

const offerCache = () => {
  const cache = new Map<string, Promise<Offer[]>>()
  return (dashboardId: string) => { if (!cache.has(dashboardId)) cache.set(dashboardId, listOffers(dashboardId)); return cache.get(dashboardId)! }
}


/** Ja comprou (por este ou outro pedido) ou gerou um pedido mais novo: so o mais recente recebe lembrete. */
async function supersededBy(o: RecoveryOrder) {
  const r = await db.execute({
    sql: `SELECT x.status FROM orders x WHERE x.dashboard_id = ? AND lower(trim(x.customer_email)) = ? AND x.id <> ?
            AND ((x.status = 'paid' AND x.created_at >= ?) OR (x.status = 'waiting_payment' AND x.created_at > ?)) LIMIT 1`,
    args: [o.dashboard_id, o.email, o.id, new Date(Date.parse(o.created_at) - 86400e3).toISOString(), o.created_at],
  })
  return (r.rows[0] as DbRow)?.status as string | undefined
}

/** Texto e link de um lembrete. Nulo quando nao ha para onde mandar a pessoa pagar. */
function reminderFor(o: RecoveryOrder, step: number, s: RecoverySettings, offer: Offer | undefined, origin: string) {
  const cfg = offer ? s.offers[offer.id] : undefined
  const pay = paymentInfo(o.raw)
  const checkout = offer?.checkoutLinks.find((l) => /^https?:\/\//i.test(l)) || ''
  const target = reminderLink(step, o.payment_method, pay.paymentUrl, checkout, cfg?.discountUrl || '', pay.pixUrl)
  // Sem destino possivel nem Pix para mostrar, nao ha o que mandar.
  if (!target && !(methodKind(o.payment_method) === 'pix' && pay.pixCode && step < 3)) return null
  const link = smartUrl(origin, o.id, step)
  const unsubscribe = optoutUrl(origin, o.email)
  const lang = detectLang({ country: o.customer_country, currency: o.currency, raw: o.raw }, cfg?.lang).lang
  // So entra no teste quem tem variante B preenchida neste passo; o resto e A.
  const variant: 'A' | 'B' = abVariant(o.id) === 'B' && hasVariantB(s.variants[lang][String(step) as '1' | '2' | '3']) ? 'B' : 'A'
  const mail = buildEmail({
    step: step as 1 | 2 | 3, lang, templates: s.templates, variants: s.variants, variant, name: o.customer_name, product: o.product || offer?.name || 'seu produto',
    method: o.payment_method, link, pixCode: pay.pixCode, barcode: isVoucher(o.payment_method) ? pay.barcode : null,
    discountLabel: cfg?.discountLabel, discountHours: s.discountHours, optoutUrl: unsubscribe, sender: s.fromName,
  })
  return { mail, unsubscribe, link, target, variant }
}

export type ManualPlan = { step: number | null; resend?: boolean; to: string; subject: string; link: string; reason: string; lang?: string; langWhy?: string }

/**
 * Envio manual pelo painel: o proximo lembrete do pedido, agora, sem esperar o horario nem a data de inicio.
 * Continua respeitando quem pediu para sair e pedido ja pago.
 */
export async function manualPlan(orderId: string, origin: string, wanted?: number): Promise<ManualPlan & { order?: RecoveryOrder; s?: RecoverySettings }> {
  await initDb()
  const s = await getRecovery()
  const r = await db.execute({ sql: `SELECT ${ORDER_FIELDS}, o.status FROM orders o WHERE o.id = ?`, args: [orderId] })
  const o = typedRows<RecoveryOrder>(r)[0]
  const none = (reason: string, to = ''): ManualPlan => ({ step: null, to, subject: '', link: '', reason })
  if (!o) return none('Pedido não encontrado.')
  if (o.status !== 'waiting_payment') return none('Só pedidos pendentes recebem lembrete.')
  if (!o.email || !o.email.includes('@')) return none('Pedido sem e-mail.')
  if (!emailReady(s)) return none('Configure a RESEND_API_KEY e o e-mail de envio em Configurações → Recuperação.', o.email)
  const out = await db.execute({ sql: `SELECT 1 FROM email_optouts WHERE email = ?`, args: [o.email] })
  if (out.rows.length) return none('Este cliente pediu para não receber mais e-mails.', o.email)
  const offer = offerOfProduct(await listOffers(o.dashboard_id), o.product)
  const cfg = offer ? s.offers[offer.id] : undefined
  if (cfg?.mode === 'off') return none('A recuperação está desligada nesta oferta.', o.email)
  const sent = String(o.sent || '').split(',').filter(Boolean).map(Number).filter((n) => n <= 3)
  const last = sent.length ? Math.max(...sent) : 0
  // Sem passo pedido: o proximo. Com passo pedido: um ja enviado (reenvio) ou o proximo.
  const step = wanted && sent.includes(wanted) ? wanted : last + 1
  if (wanted && wanted !== step) return none('Este lembrete ainda não pode ser enviado.', o.email)
  if (step > 3 || (step === 3 && !cfg?.discountUrl)) return none(step > 3 ? 'Os 3 lembretes já foram enviados.' : 'Os 2 lembretes já foram enviados. Cadastre o link de desconto da oferta para liberar o 3º.', o.email)
  const plan = reminderFor(o, step, s, offer, origin)
  if (!plan) return none('Sem link para pagar: a plataforma não mandou o link do Pix/boleto e a oferta não tem checkout cadastrado.', o.email)
  const other = await supersededBy(o)
  const reason = other === 'paid' ? 'Atenção: este e-mail já tem uma compra paga depois deste pedido.' : other ? 'Atenção: este cliente tem um pedido pendente mais novo.' : ''
  const l = detectLang({ country: o.customer_country, currency: o.currency, raw: o.raw }, cfg?.lang)
  return { step, resend: sent.includes(step), to: o.email, subject: plan.mail.subject, link: plan.target || 'Página do Pix gerado (QR Code e copia-e-cola)', reason, lang: l.lang, langWhy: l.why, order: o, s }
}

export async function sendManual(orderId: string, origin: string, expectedStep: number, again = false) {
  const plan = await manualPlan(orderId, origin, again ? expectedStep : undefined)
  if (!plan.step || !plan.order || !plan.s) throw new Error(plan.reason)
  // A tela confirmou um passo: se outro envio passou na frente, nao manda o seguinte sem perguntar de novo.
  if (plan.step !== expectedStep) throw new Error('Este lembrete acabou de ser enviado. Atualize a página.')
  const offer = offerOfProduct(await listOffers(plan.order.dashboard_id), plan.order.product)
  const r = reminderFor(plan.order, plan.step, plan.s, offer, origin)!
  if (plan.resend) await resend(plan.order, plan.step, plan.s, r.mail, r.unsubscribe, r.variant)
  else if (!(await sendOnce(plan.order, plan.step, plan.s, r.mail, r.unsubscribe, r.variant))) throw new Error('Este lembrete já foi enviado.')
  return { step: plan.step, to: plan.to }
}

/** Historico de e-mails de um pedido, para a tela de pedidos. */
export async function orderRecovery(orderId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT step, status, created_at FROM recovery_emails WHERE order_id = ? ORDER BY step`, args: [orderId] })
  return r.rows.map((x) => ({ step: Number(x.step), status: String(x.status), at: String(x.created_at) }))
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type RecoveryRun = { reminders: number; skipped: Record<string, number>; errors: string[] }

/** Uma rodada: chamada pelo agendador a cada ~15 min. */
export async function runRecovery(origin: string, now = new Date()): Promise<RecoveryRun> {
  const out: RecoveryRun = { reminders: 0, skipped: {}, errors: [] }
  const skip = (why: string) => { out.skipped[why] = (out.skipped[why] ?? 0) + 1 }
  const s = await getRecovery()
  if (!s.enabled || !s.startedAt) return { ...out, skipped: { desligada: 1 } }
  if (!emailReady(s)) return { ...out, errors: ['Configure RESEND_API_KEY e o e-mail de envio.'] }

  const offersOf = offerCache()
  const since = new Date(Math.max(Date.parse(s.startedAt), now.getTime() - MAX_AGE_HOURS * 3600e3)).toISOString()
  let sends = 0

  // Pedidos pendentes criados depois que a recuperacao foi ligada.
  const pending = await db.execute({
    sql: `SELECT ${ORDER_FIELDS} FROM orders o
          WHERE o.status = 'waiting_payment' AND o.parent_id IS NULL AND o.created_at >= ? AND o.created_at >= ?
            AND o.customer_email LIKE '%@%'
            AND lower(trim(o.customer_email)) NOT IN (SELECT email FROM email_optouts)
          ORDER BY o.created_at LIMIT 500`,
    args: [s.startedAt, since],
  })

  for (const o of typedRows<RecoveryOrder>(pending)) {
    if (sends >= MAX_SENDS_PER_RUN) break
    const offer = offerOfProduct(await offersOf(o.dashboard_id), o.product)
    const cfg = offer ? s.offers[offer.id] : undefined
    if (cfg?.mode !== 'auto') { skip(cfg?.mode === 'off' ? 'oferta desligada' : 'oferta no modo manual'); continue }
    const sent = String(o.sent || '').split(',').filter(Boolean).map(Number)
    const step = dueStep(o.created_at, now, sent, s.delays, !!cfg?.discountUrl)
    if (!step) continue
    if (!canSendNow(o.customer_country, now)) { skip('fora do horario'); continue }

    // Ja comprou (por este ou outro pedido) ou gerou um pedido mais novo: so o mais recente recebe lembrete.
    if (await supersededBy(o)) { skip('ja comprou ou pedido mais novo'); continue }

    const r = reminderFor(o, step, s, offer, origin)
    if (!r) { skip('sem link de pagamento'); continue }
    const { mail, unsubscribe, variant } = r

    try {
      if (await sendOnce(o, step, s, mail, unsubscribe, variant)) { out.reminders++; sends++; await wait(600) }
    } catch (e) { out.errors.push(String(errMessage(e) || e)); if (out.errors.length > 5) break }
  }

  return out
}

/** Quantos lembretes sairam e quantos desses pedidos acabaram pagos, pelo ultimo lembrete antes do pagamento. */
export async function recoveryStats(dashboardId: string, days = 30) {
  await initDb()
  const since = new Date(Date.now() - days * 86400e3).toISOString()
  const r = await db.execute({
    sql: `SELECT step, COUNT(*) AS sent, SUM(paid) AS recovered, SUM(CASE WHEN paid = 1 THEN gross_cents ELSE 0 END) AS amount_cents
          FROM (SELECT MAX(r.step) AS step, o.status = 'paid' AS paid, o.gross_cents
                FROM recovery_emails r JOIN orders o ON o.id = r.order_id
                WHERE r.dashboard_id = ? AND r.status = 'sent' AND r.step <= 3 AND r.created_at >= ?
                GROUP BY r.order_id)
          GROUP BY step ORDER BY step`,
    args: [dashboardId, since],
  })
  return {
    days,
    steps: r.rows.map((x) => ({ step: Number(x.step), sent: Number(x.sent), recovered: Number(x.recovered || 0), amountCents: Number(x.amount_cents || 0) })),
  }
}

/** Teste A/B: por variante, enviados, cliques, vendas recuperadas e receita liquida recuperada. */
export async function recoveryByVariant(dashboardId: string, days = 30) {
  await initDb()
  const since = new Date(Date.now() - days * 86400e3).toISOString()
  const [sent, clicks, paid] = await Promise.all([
    db.execute({ sql: `SELECT variant, COUNT(*) AS n FROM recovery_emails WHERE dashboard_id = ? AND status = 'sent' AND step <= 3 AND created_at >= ? GROUP BY variant`, args: [dashboardId, since] }),
    db.execute({
      sql: `SELECT e.variant, COUNT(DISTINCT c.order_id || '-' || c.step) AS n FROM recovery_clicks c JOIN recovery_emails e ON e.order_id = c.order_id AND e.step = c.step
            WHERE e.dashboard_id = ? AND e.status = 'sent' AND c.created_at >= ? GROUP BY e.variant`,
      args: [dashboardId, since],
    }),
    // Cada pedido conta uma vez, na variante do ultimo lembrete antes do pagamento.
    db.execute({
      sql: `SELECT variant, SUM(paid) AS recovered, SUM(CASE WHEN paid = 1 THEN net_cents ELSE 0 END) AS net_cents
            FROM (SELECT MAX(r.step) AS step, r.variant AS variant, o.status = 'paid' AS paid, o.net_cents
                  FROM recovery_emails r JOIN orders o ON o.id = r.order_id
                  WHERE r.dashboard_id = ? AND r.status = 'sent' AND r.step <= 3 AND r.created_at >= ? GROUP BY r.order_id) GROUP BY variant`,
      args: [dashboardId, since],
    }),
  ])
  const by = (rows: DbRow[], f: string) => new Map(rows.map((x) => [String(x.variant), Number(x[f] || 0)]))
  const s = by(sent.rows, 'n'), c = by(clicks.rows, 'n'), v = by(paid.rows, 'recovered'), n = by(paid.rows, 'net_cents')
  return (['A', 'B'] as const).map((variant) => ({ variant, sent: s.get(variant) ?? 0, clicks: c.get(variant) ?? 0, recovered: v.get(variant) ?? 0, netCents: n.get(variant) ?? 0 }))
}

/* ---------- clique no botao do e-mail ---------- */

const pixCache = new Map<string, { state: PixState; at: number }>()
/** Pergunta ao banco, pelo endereco gravado no proprio codigo, se o Pix ainda vale. */
export async function pixState(code: string, now = new Date()): Promise<PixState> {
  const hit = pixCache.get(code)
  if (hit && now.getTime() - hit.at < 5 * 60e3) return hit.state
  let state: PixState = 'unknown'
  const loc = pixLocation(code)
  // So endereco de banco com nome (nunca IP ou rede interna): o codigo veio de fora.
  if (loc && /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(loc) && !/^(localhost|[\d.]+)(\/|:)/i.test(loc) && await publicHost(loc.split('/')[0])) {
    try {
      const res = await fetch(`https://${loc}`, { signal: AbortSignal.timeout(3500), redirect: 'error', headers: { Accept: 'application/jose, text/plain' } })
      if (res.ok) state = pixStateFromJws((await res.text()).slice(0, 20000), now)
      else if (res.status === 404 || res.status === 410) state = 'expired'
    } catch { /* banco fora do ar: deixa a pessoa tentar o Pix */ }
  }
  if (pixCache.size > 500) pixCache.clear()
  pixCache.set(code, { state, at: now.getTime() })
  return state
}

export type ClickResult =
  | { type: 'redirect'; url: string }
  | { type: 'pix'; code: string; product: string; lang: 'pt' | 'es'; checkout: string; amountCents: number; currency: string }
  | { type: 'paid'; lang: 'pt' | 'es' }
  | { type: 'invalid' }

export async function resolveClick(token: string, step: number): Promise<ClickResult> {
  const orderId = openToken(token)
  if (!orderId) return { type: 'invalid' }
  await initDb()
  const r = await db.execute({ sql: `SELECT ${ORDER_FIELDS}, o.status, o.gross_cents, o.original_currency FROM orders o WHERE o.id = ?`, args: [orderId] })
  const o = typedRows<RecoveryOrder>(r)[0]
  if (!o) return { type: 'invalid' }
  if (![1, 2, 3].includes(step)) step = 1
  await db.execute({ sql: `INSERT INTO recovery_clicks (order_id, step) VALUES (?, ?)`, args: [orderId, step] }).catch(() => {})
  const s = await getRecovery()
  const offer = offerOfProduct(await listOffers(o.dashboard_id), o.product)
  const cfg = offer ? s.offers[offer.id] : undefined
  const lang = detectLang({ country: o.customer_country, currency: o.currency, raw: o.raw }, cfg?.lang).lang
  if (o.status === 'paid') return { type: 'paid', lang }
  const pay = paymentInfo(o.raw)
  const kind = methodKind(o.payment_method)
  const checkout = offer?.checkoutLinks.find((l) => /^https?:\/\//i.test(l)) || ''
  const state = kind === 'pix' && pay.pixCode && step < 3 ? await pixState(pay.pixCode) : 'unknown'
  const t = clickTarget({ step, kind, paymentUrl: pay.paymentUrl, pixUrl: pay.pixUrl, pixCode: pay.pixCode, pixState: state, checkout, discountUrl: cfg?.discountUrl || '' })
  if (t.type === 'redirect') return t
  if (t.type === 'pix' && pay.pixCode) {
    return { type: 'pix', code: pay.pixCode, product: o.product || offer?.name || '', lang, checkout: checkout || pay.pixUrl || '', amountCents: Number(o.gross_cents || 0), currency: o.currency || 'BRL' }
  }
  return { type: 'invalid' }
}

/* ---------- meios de pagamento vistos ---------- */

/** Cada meio de pagamento que ja chegou e o que a recuperacao consegue fazer com ele. */
export async function methodsSeen(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT COALESCE(NULLIF(integration_name, ''), platform) AS platform, payment_method, raw, customer_country FROM orders
          WHERE dashboard_id = ? AND payment_method IS NOT NULL AND created_at >= ? ORDER BY created_at DESC LIMIT 600`,
    args: [dashboardId, new Date(Date.now() - 90 * 86400e3).toISOString()],
  })
  const groups = new Map<string, { platform: string; method: string; kind: string; label: string; orders: number; voucherLink: number; pixCode: number; pixPage: number; barcode: number; countries: Set<string> }>()
  for (const o of typedRows<{ platform: string; payment_method: string; raw: string | null; customer_country: string | null }>(r)) {
    const key = `${o.platform}|${o.payment_method}`
    let g = groups.get(key)
    if (!g) {
      const kind = methodKind(o.payment_method)
      g = { platform: String(o.platform), method: String(o.payment_method), kind, label: KIND_LABEL[kind], orders: 0, voucherLink: 0, pixCode: 0, pixPage: 0, barcode: 0, countries: new Set() }
      groups.set(key, g)
    }
    g.orders++
    if (o.customer_country) g.countries.add(String(o.customer_country))
    const pay = paymentInfo(o.raw)
    if (pay.paymentUrl) g.voucherLink++
    if (pay.pixCode) g.pixCode++
    if (pay.pixUrl) g.pixPage++
    if (pay.barcode) g.barcode++
  }
  return [...groups.values()].map((g) => ({ ...g, countries: [...g.countries].slice(0, 6) })).sort((a, b) => b.orders - a.orders)
}

/** Cliques nos lembretes, por passo, para os resultados. */
export async function recoveryClicks(dashboardId: string, days = 30) {
  const r = await db.execute({
    sql: `SELECT c.step, COUNT(DISTINCT c.order_id) AS n FROM recovery_clicks c JOIN orders o ON o.id = c.order_id
          WHERE o.dashboard_id = ? AND c.created_at >= ? GROUP BY c.step`,
    args: [dashboardId, new Date(Date.now() - days * 86400e3).toISOString()],
  })
  return Object.fromEntries(r.rows.map((x) => [Number(x.step), Number(x.n)]))
}

/** Telefone so com digitos e DDI. Sem DDI, so o Brasil (10 ou 11 digitos) ganha 55; o resto precisa vir completo. */
export function whatsappNumber(phone: string | null | undefined, country: string | null | undefined): string | null {
  const raw = String(phone || '').trim()
  let d = raw.replace(/\D/g, '').replace(/^00/, '')
  if (!d) return null
  if (!raw.startsWith('+') && String(country || '').toUpperCase() === 'BR' && !(d.startsWith('55') && d.length >= 12)) d = `55${d.replace(/^0+/, '')}`
  return d.length >= 11 && d.length <= 15 ? d : null
}

const WHATSAPP_TEXT = {
  pt: (nome: string, produto: string, link: string) => `Olá${nome ? `, ${nome}` : ''}! Vi que você começou a compra de ${produto}, mas o pagamento ainda não foi confirmado. Se precisar de ajuda, é só me chamar. Para concluir é rapidinho: ${link}`,
  es: (nome: string, produto: string, link: string) => `¡Hola${nome ? `, ${nome}` : ''}! Vi que empezaste la compra de ${produto}, pero el pago aún no se confirmó. Si necesitas ayuda, escríbeme. Para completarla es muy rápido: ${link}`,
} as const

/** Link do WhatsApp com a mensagem pronta e o link inteligente de pagamento. Envio manual: nada e registrado. */
export async function whatsappPlan(dashboardId: string, orderId: string, origin: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT ${ORDER_FIELDS}, o.status, o.customer_phone AS phone FROM orders o WHERE o.id = ? AND o.dashboard_id = ?`,
    args: [orderId, dashboardId],
  })
  const o = typedRows<RecoveryOrder>(r)[0]
  if (!o) return { error: 'Pedido não encontrado.' }
  if (o.status !== 'waiting_payment') return { error: 'Só pedidos pendentes podem ser recuperados.' }
  const number = whatsappNumber(o.phone, o.customer_country)
  if (!number) return { error: 'Telefone ausente ou sem DDI.' }
  const s = await getRecovery()
  const offer = offerOfProduct(await listOffers(o.dashboard_id), o.product)
  const { lang } = detectLang({ country: o.customer_country, currency: o.currency, raw: o.raw }, offer ? s.offers[offer.id]?.lang : undefined)
  const first = String(o.customer_name || '').trim().split(/\s+/)[0] || ''
  const text = WHATSAPP_TEXT[lang](first, String(o.product || (lang === 'es' ? 'tu pedido' : 'seu pedido')), smartUrl(origin, orderId, 1))
  return { url: `https://wa.me/${number}?text=${encodeURIComponent(text)}`, lang }
}
