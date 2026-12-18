import { db, initDb } from './db'
import { listOffers, offerOfProduct, type Offer } from './offer-config'
import {
  buildEmail, canSendNow, cleanRecovery, detectLang, dueStep, isVoucher, MAX_AGE_HOURS, reminderLink, optoutToken, paymentInfo, validOptout,
  type RecoverySettings,
} from './recovery-plan'

/* Recuperacao de vendas pendentes por e-mail (Resend). So lembra quem nao pagou; nao entrega produto. */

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

/** Reenvio pedido no painel: manda de novo um passo ja enviado e atualiza a data dele. */
async function resend(o: any, step: number, s: RecoverySettings, mail: { subject: string; html: string; text: string }, unsubscribe: string) {
  // Chave nova a cada reenvio: com a mesma, a Resend descartaria o e-mail como repetido.
  const id = await sendEmail(s, o.email, `${o.id}-${step}-${Date.now()}`, mail, unsubscribe)
  await db.execute({
    sql: `INSERT INTO recovery_emails (order_id, step, dashboard_id, email, status, provider_id) VALUES (?, ?, ?, ?, 'sent', ?)
          ON CONFLICT (order_id, step) DO UPDATE SET status = 'sent', provider_id = excluded.provider_id, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    args: [o.id, step, o.dashboard_id, o.email, id],
  })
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
  const link = reminderLink(step, o.payment_method, pay.paymentUrl, checkout, cfg?.discountUrl || '')
  if (!link) return null
  const unsubscribe = optoutUrl(origin, o.email)
  const mail = buildEmail({
    step: step as 1 | 2 | 3, lang: detectLang({ country: o.customer_country, currency: o.currency, raw: o.raw }, cfg?.lang).lang, templates: s.templates, name: o.customer_name, product: o.product || offer?.name || 'seu produto',
    method: o.payment_method, link, pixCode: pay.pixCode, barcode: isVoucher(o.payment_method) ? pay.barcode : null,
    discountLabel: cfg?.discountLabel, discountHours: s.discountHours, optoutUrl: unsubscribe, sender: s.fromName,
  })
  return { mail, unsubscribe, link }
}

export type ManualPlan = { step: number | null; resend?: boolean; to: string; subject: string; link: string; reason: string; lang?: string; langWhy?: string }

/**
 * Envio manual pelo painel: o proximo lembrete do pedido, agora, sem esperar o horario nem a data de inicio.
 * Continua respeitando quem pediu para sair e pedido ja pago.
 */
export async function manualPlan(orderId: string, origin: string, wanted?: number): Promise<ManualPlan & { order?: any; s?: RecoverySettings }> {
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
  // Sem passo pedido: o proximo. Com passo pedido: um ja enviado (reenvio) ou o proximo.
  const step = wanted && sent.includes(wanted) ? wanted : last + 1
  if (wanted && wanted !== step) return none('Este lembrete ainda não pode ser enviado.', o.email)
  if (step > 3 || (step === 3 && !cfg?.discountUrl)) return none(step > 3 ? 'Os 3 lembretes já foram enviados.' : 'Os 2 lembretes já foram enviados. Cadastre o link de desconto da oferta para liberar o 3º.', o.email)
  const plan = reminderFor(o, step, s, offer, origin)
  if (!plan) return none('Sem link para pagar: a plataforma não mandou o link do Pix/boleto e a oferta não tem checkout cadastrado.', o.email)
  const other = await supersededBy(o)
  const reason = other === 'paid' ? 'Atenção: este e-mail já tem uma compra paga depois deste pedido.' : other ? 'Atenção: este cliente tem um pedido pendente mais novo.' : ''
  const l = detectLang({ country: o.customer_country, currency: o.currency, raw: o.raw }, cfg?.lang)
  return { step, resend: sent.includes(step), to: o.email, subject: plan.mail.subject, link: plan.link, reason, lang: l.lang, langWhy: l.why, order: o, s }
}

export async function sendManual(orderId: string, origin: string, expectedStep: number, again = false) {
  const plan = await manualPlan(orderId, origin, again ? expectedStep : undefined)
  if (!plan.step || !plan.order || !plan.s) throw new Error(plan.reason)
  // A tela confirmou um passo: se outro envio passou na frente, nao manda o seguinte sem perguntar de novo.
  if (plan.step !== expectedStep) throw new Error('Este lembrete acabou de ser enviado. Atualize a página.')
  const offer = offerOfProduct(await listOffers(plan.order.dashboard_id), plan.order.product)
  const r = reminderFor(plan.order, plan.step, plan.s, offer, origin)!
  if (plan.resend) await resend(plan.order, plan.step, plan.s, r.mail, r.unsubscribe)
  else if (!(await sendOnce(plan.order, plan.step, plan.s, r.mail, r.unsubscribe))) throw new Error('Este lembrete já foi enviado.')
  return { step: plan.step, to: plan.to }
}

/** Historico de e-mails de um pedido, para a tela de pedidos. */
export async function orderRecovery(orderId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT step, status, created_at FROM recovery_emails WHERE order_id = ? ORDER BY step`, args: [orderId] })
  return (r.rows as any[]).map((x) => ({ step: Number(x.step), status: String(x.status), at: String(x.created_at) }))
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
    steps: (r.rows as any[]).map((x) => ({ step: Number(x.step), sent: Number(x.sent), recovered: Number(x.recovered || 0), amountCents: Number(x.amount_cents || 0) })),
  }
}
