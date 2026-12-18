import { db, initDb } from './db'
import { listOffers, offerOfProduct, type Offer } from './offer-config'
import {
  buildEmail, canSendNow, cleanRecovery, dueStep, langOf, MAX_AGE_HOURS, optoutToken, paymentInfo, validOptout,
  type RecoverySettings,
} from './recovery-plan'

/* Recuperacao de vendas pendentes por e-mail (Resend) e e-mail de acesso depois da compra. */

const ACCESS_STEP = 4
const MAX_SENDS_PER_RUN = 60

export async function getRecovery(): Promise<RecoverySettings> {
  await initDb()
  const r = await db.execute(`SELECT value FROM settings WHERE key = 'recovery'`)
  try { return cleanRecovery(JSON.parse(String((r.rows[0] as any)?.value || '{}'))) } catch { return cleanRecovery({}) }
}

export async function saveRecovery(input: unknown) {
  const settings = cleanRecovery(input, await getRecovery())
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES ('recovery', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    args: [JSON.stringify(settings)],
  })
  return settings
}

const secret = () => process.env.RECOVERY_SECRET || process.env.CRON_SECRET || process.env.PANEL_PASSWORD || ''
const baseUrl = (origin: string) => (process.env.APP_URL || origin).replace(/\/$/, '')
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
  const j: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Resend ${res.status}: ${j?.message || j?.name || 'erro'}`)
  return String(j?.id || '')
}

/** Reserva o passo antes de mandar: duas execucoes ao mesmo tempo nao mandam o mesmo e-mail. */
async function sendOnce(o: any, step: number, s: RecoverySettings, mail: { subject: string; html: string; text: string }, unsubscribe: string) {
  const reserved = await db.execute({
    sql: `INSERT INTO recovery_emails (order_id, step, dashboard_id, email) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    args: [o.id, step, o.dashboard_id, o.email],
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

const ORDER_FIELDS = `o.id, o.dashboard_id, o.payment_method, o.customer_name, lower(trim(o.customer_email)) AS email, o.customer_country,
  o.currency, o.created_at, o.raw,
  (SELECT group_concat(step) FROM recovery_emails r WHERE r.order_id = o.id) AS sent,
  (SELECT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.is_bump LIMIT 1) AS product`

const offerCache = () => {
  const cache = new Map<string, Promise<Offer[]>>()
  return (dashboardId: string) => { if (!cache.has(dashboardId)) cache.set(dashboardId, listOffers(dashboardId)); return cache.get(dashboardId)! }
}


/** Ja comprou (por este ou outro pedido) ou gerou um pedido mais novo: so o mais recente recebe lembrete. */
async function supersededBy(o: any) {
  const r = await db.execute({
    sql: `SELECT x.status FROM orders x WHERE x.dashboard_id = ? AND lower(trim(x.customer_email)) = ? AND x.id <> ?
            AND ((x.status = 'paid' AND x.created_at >= ?) OR (x.status = 'waiting_payment' AND x.created_at > ?)) LIMIT 1`,
    args: [o.dashboard_id, o.email, o.id, new Date(Date.parse(o.created_at) - 86400e3).toISOString(), o.created_at],
  })
  return (r.rows[0] as any)?.status as string | undefined
}

/** Texto e link de um lembrete. Nulo quando nao ha para onde mandar a pessoa pagar. */
function reminderFor(o: any, step: number, s: RecoverySettings, offer: Offer | undefined, origin: string) {
  const cfg = offer ? s.offers[offer.id] : undefined
  const pay = paymentInfo(o.raw)
  const checkout = offer?.checkoutLinks.find((l) => /^https?:\/\//i.test(l)) || ''
  // Pix costuma expirar rapido: so o 1o e-mail usa o link do pagamento gerado; os outros mandam ao checkout.
  const link = step === 3 ? cfg?.discountUrl || ''
    : step === 1 || o.payment_method === 'boleto' ? pay.paymentUrl || checkout
      : checkout || pay.paymentUrl || ''
  if (!link) return null
  const unsubscribe = optoutUrl(origin, o.email)
  const mail = buildEmail({
    step: step as 1 | 2 | 3, lang: langOf(o.customer_country, o.currency), name: o.customer_name, product: o.product || offer?.name || 'seu produto',
    method: o.payment_method, link, pixCode: pay.pixCode, barcode: o.payment_method === 'boleto' ? pay.barcode : null,
    discountLabel: cfg?.discountLabel, discountHours: s.discountHours, optoutUrl: unsubscribe, sender: s.fromName,
  })
  return { mail, unsubscribe, link }
}

export type ManualPlan = { step: number | null; to: string; subject: string; link: string; reason: string }

/**
 * Envio manual pelo painel: o proximo lembrete do pedido, agora, sem esperar o horario nem a data de inicio.
 * Continua respeitando quem pediu para sair e pedido ja pago.
 */
export async function manualPlan(orderId: string, origin: string): Promise<ManualPlan & { order?: any; s?: RecoverySettings }> {
  await initDb()
  const s = await getRecovery()
  const r = await db.execute({ sql: `SELECT ${ORDER_FIELDS}, o.status FROM orders o WHERE o.id = ?`, args: [orderId] })
  const o = r.rows[0] as any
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
  const step = last + 1
  if (step > 3 || (step === 3 && !cfg?.discountUrl)) return none(step > 3 ? 'Os 3 lembretes já foram enviados.' : 'Os 2 lembretes já foram enviados. Cadastre o link de desconto da oferta para liberar o 3º.', o.email)
  const plan = reminderFor(o, step, s, offer, origin)
  if (!plan) return none('Sem link para pagar: a plataforma não mandou o link do Pix/boleto e a oferta não tem checkout cadastrado.', o.email)
  const other = await supersededBy(o)
  const reason = other === 'paid' ? 'Atenção: este e-mail já tem uma compra paga depois deste pedido.' : other ? 'Atenção: este cliente tem um pedido pendente mais novo.' : ''
  return { step, to: o.email, subject: plan.mail.subject, link: plan.link, reason, order: o, s }
}

export async function sendManual(orderId: string, origin: string, expectedStep: number) {
  const plan = await manualPlan(orderId, origin)
  if (!plan.step || !plan.order || !plan.s) throw new Error(plan.reason)
  // A tela confirmou um passo: se outro envio passou na frente, nao manda o seguinte sem perguntar de novo.
  if (plan.step !== expectedStep) throw new Error('Este lembrete acabou de ser enviado. Atualize a página.')
  const offer = offerOfProduct(await listOffers(plan.order.dashboard_id), plan.order.product)
  const r = reminderFor(plan.order, plan.step, plan.s, offer, origin)!
  if (!(await sendOnce(plan.order, plan.step, plan.s, r.mail, r.unsubscribe))) throw new Error('Este lembrete já foi enviado.')
  return { step: plan.step, to: plan.to }
}

/** Historico de e-mails de um pedido, para a tela de pedidos. */
export async function orderRecovery(orderId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT step, status, created_at FROM recovery_emails WHERE order_id = ? ORDER BY step`, args: [orderId] })
  return (r.rows as any[]).map((x) => ({ step: Number(x.step), status: String(x.status), at: String(x.created_at) }))
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type RecoveryRun = { reminders: number; access: number; skipped: Record<string, number>; errors: string[] }

/** Uma rodada: chamada pelo agendador a cada ~15 min. */
export async function runRecovery(origin: string, now = new Date()): Promise<RecoveryRun> {
  const out: RecoveryRun = { reminders: 0, access: 0, skipped: {}, errors: [] }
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

  for (const o of pending.rows as any[]) {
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
    const { mail, unsubscribe } = r

    try {
      if (await sendOnce(o, step, s, mail, unsubscribe)) { out.reminders++; sends++; await wait(600) }
    } catch (e: any) { out.errors.push(String(e?.message || e)); if (out.errors.length > 5) break }
  }

  if (s.accessEmail) {
    const r = await sendAccessEmails(origin, s, now, MAX_SENDS_PER_RUN - sends, offersOf)
    out.access += r.sent
    out.errors.push(...r.errors)
  }
  return out
}

/** E-mail proprio com o link do produto logo depois da compra: menos reembolso de quem nao achou o acesso. */
export async function sendAccessEmails(origin: string, s?: RecoverySettings, now = new Date(), limit = 20, offersOf = offerCache(), orderId?: string) {
  const out = { sent: 0, errors: [] as string[] }
  s ??= await getRecovery()
  if (!s.enabled || !s.accessEmail || !s.startedAt || !emailReady(s) || limit <= 0) return out
  const since = new Date(Math.max(Date.parse(s.startedAt), now.getTime() - 2 * 86400e3)).toISOString()
  const paid = await db.execute({
    sql: `SELECT ${ORDER_FIELDS} FROM orders o
          WHERE o.status = 'paid' AND o.parent_id IS NULL AND o.created_at >= ? AND COALESCE(o.approved_at, o.created_at) >= ?
            ${orderId ? 'AND o.id = ?' : ''}
            AND o.customer_email LIKE '%@%'
            AND NOT EXISTS (SELECT 1 FROM recovery_emails r WHERE r.order_id = o.id AND r.step = ${ACCESS_STEP})
          ORDER BY o.created_at LIMIT ?`,
    args: orderId ? [s.startedAt, since, orderId, limit] : [s.startedAt, since, limit],
  })
  for (const o of paid.rows as any[]) {
    const offer = offerOfProduct(await offersOf(o.dashboard_id), o.product)
    const cfg = offer ? s.offers[offer.id] : undefined
    if (cfg?.mode !== 'auto' || !cfg.accessUrl) continue
    const unsubscribe = optoutUrl(origin, o.email)
    const mail = buildEmail({
      step: 'access', lang: langOf(o.customer_country, o.currency), name: o.customer_name, product: o.product || offer!.name,
      method: o.payment_method, link: cfg.accessUrl, optoutUrl: unsubscribe, sender: s.fromName,
    })
    try {
      if (await sendOnce(o, ACCESS_STEP, s, mail, unsubscribe)) { out.sent++; await wait(600) }
    } catch (e: any) { out.errors.push(String(e?.message || e)); if (out.errors.length > 5) break }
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
  const access = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM recovery_emails WHERE dashboard_id = ? AND status = 'sent' AND step = ${ACCESS_STEP} AND created_at >= ?`,
    args: [dashboardId, since],
  })
  return {
    days,
    steps: (r.rows as any[]).map((x) => ({ step: Number(x.step), sent: Number(x.sent), recovered: Number(x.recovered || 0), amountCents: Number(x.amount_cents || 0) })),
    access: Number((access.rows[0] as any)?.n || 0),
  }
}
