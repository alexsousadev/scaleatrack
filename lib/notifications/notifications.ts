import { generateVAPIDKeys, sendNotification } from 'web-push'
import { errMessage, errProp } from '../errors'
import { typedRows, type DbRow } from '../db/query'
import type { NormalizedOrder } from '../orders/adapters'
import { db, initDb } from '../db'
import { parseBase } from '../orders/integration-url'
import { seal, unseal } from '../auth/secret-box'
import { buildRange, getSummary } from '../metrics'
import { dispatchOutbound, type HookEvent } from '../outbound'
import { cleanSettings, dueSummaryHour, isQuiet, type NotificationSettings } from './notification-settings'

export async function getSettings(): Promise<NotificationSettings> {
  await initDb()
  const r = await db.execute(`SELECT value FROM settings WHERE key = 'notifications'`)
  try { return cleanSettings(JSON.parse(String((r.rows[0] as DbRow)?.value || '{}'))) } catch { return cleanSettings({}) }
}

export async function saveSettings(input: unknown) {
  const settings = cleanSettings(input)
  await initDb()
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES ('notifications', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    args: [JSON.stringify(settings)],
  })
  return settings
}

/** Par de chaves do push, gerado uma vez por instalacao. Trocar invalida todos os aparelhos. */
async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  await initDb()
  const read = async () => (await db.execute(`SELECT value FROM settings WHERE key = 'vapid'`)).rows[0] as DbRow | undefined
  let row = await read()
  if (!row) {
    await db.execute({ sql: `INSERT INTO settings (key, value) VALUES ('vapid', ?) ON CONFLICT (key) DO NOTHING`, args: [seal(JSON.stringify(generateVAPIDKeys()))] })
    row = await read()
  }
  return JSON.parse(unseal(row?.value))
}

export const pushPublicKey = async () => (await vapidKeys()).publicKey

export { dispatchOutbound }

type Message = { title: string; body: string; url?: string; tag?: string; amount?: string }

/** Manda para todos os aparelhos e descarta os que cancelaram a permissao. */
export async function sendPush(message: Message, endpoint?: string) {
  await initDb()
  const subs = await db.execute(endpoint
    ? { sql: `SELECT endpoint, subscription FROM push_subscriptions WHERE endpoint = ?`, args: [endpoint] }
    : `SELECT endpoint, subscription FROM push_subscriptions`)
  if (!subs.rows.length) return { sent: 0, failed: 0 }
  const keys = await vapidKeys()
  const app = parseBase(process.env.APP_URL)
  const subject = app?.protocol === 'https:' ? app.origin : 'mailto:painel@example.com'
  let sent = 0
  let failed = 0
  await Promise.all(typedRows<{ endpoint: string; subscription: string }>(subs).map(async (s) => {
    try {
      await sendNotification(JSON.parse(s.subscription), JSON.stringify(message), {
        vapidDetails: { subject, ...keys }, TTL: 3600, urgency: 'high', timeout: 8000,
      })
      sent++
    } catch (e) {
      failed++
      if (errProp(e, 'statusCode') === 404 || errProp(e, 'statusCode') === 410) {
        await db.execute({ sql: `DELETE FROM push_subscriptions WHERE endpoint = ?`, args: [s.endpoint] })
      } else console.warn('Push:', errProp(e, 'statusCode') || errMessage(e))
    }
  }))
  return { sent, failed }
}

const KINDS: Partial<Record<NormalizedOrder['status'], { kind: string; title: string }>> = {
  paid: { kind: 'sale', title: '💰 Venda' },
  waiting_payment: { kind: 'pending', title: 'Pagamento gerado' },
  refunded: { kind: 'refund', title: 'Reembolso' },
  chargedback: { kind: 'refund', title: 'Chargeback' },
}

export const formatMoney = (cents: number, currency: string) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency }).replace(/ /g, ' ')

/** Nome da operacao so aparece quando ha mais de uma. */
async function operation(dashboardId: string) {
  const r = await db.execute({ sql: `SELECT name, tz_offset, currency, (SELECT COUNT(*) FROM dashboards) AS total FROM dashboards WHERE id = ?`, args: [dashboardId] })
  const row: DbRow | undefined = r.rows[0]
  if (!row) return null
  return { label: Number(row.total) > 1 ? String(row.name) : '', hour: new Date(Date.now() + Number(row.tz_offset ?? -3) * 36e5).getUTCHours(), tz: Number(row.tz_offset ?? -3), currency: String(row.currency || 'BRL') }
}

/** Grava o aviso uma unica vez por chave. Devolve false se ja existia (webhook repetido). */
async function record(dashboardId: string, key: string, kind: string, message: Message, silent: boolean) {
  const r = await db.execute({
    sql: `INSERT INTO notifications (dashboard_id, dedupe_key, kind, title, body, silent) VALUES (?,?,?,?,?,?)
          ON CONFLICT (dashboard_id, dedupe_key) DO NOTHING`,
    args: [dashboardId, key, kind, message.title, message.body, silent ? 1 : 0],
  })
  return r.rowsAffected > 0
}

export async function notifyOrder(dashboardId: string, platform: string, order: NormalizedOrder) {
  const type = KINDS[order.status]
  if (!type) return
  // As plataformas reenviam vendas antigas: so avisa do que aconteceu nas ultimas 24h.
  // Venda paga vale pela data da aprovacao (ou agora, se o aviso nao trouxe): pagamento tardio de um Pix antigo e novidade.
  const happened = order.status === 'paid' ? order.approvedAt : type.kind === 'refund' ? order.refundedAt : order.createdAt
  if (happened && Date.now() - new Date(happened).getTime() > 864e5) return

  const settings = await getSettings()
  const pushEnabled = settings.enabled && !(type.kind === 'refund' && !settings.refunds) && !(type.kind === 'pending' && !settings.pending)
  const outboundEvent: HookEvent | null = type.kind === 'sale' ? 'venda_aprovada' : type.kind === 'refund' ? 'reembolso' : null
  if (!pushEnabled && !outboundEvent) return
  const op = await operation(dashboardId)
  if (!op) return

  const main = order.items.find((i) => !i.isBump) || order.items[0]
  const campaign = order.utms?.utm_campaign?.split('|')[0]
  const detail = settings.detail === 'product' ? main?.productName : settings.detail === 'campaign' ? campaign || 'Sem campanha' : ''
  const amount = formatMoney(order.netCents, order.currency || 'BRL')
  const message: Message = {
    title: type.kind === 'sale' && main?.isBump ? '💰 Order bump' : type.title,
    // Igual a Cashflow: titulo curto e o valor no corpo, que aparece mesmo com a notificacao fechada.
    body: [[detail, op.label].filter(Boolean).join(' · '), amount].filter(Boolean).join(' — '),
    amount,
    url: '/pedidos',
  }
  const silent = !pushEnabled || isQuiet(settings, op.hour)
  const key = `${platform}-${order.externalId}-${order.status}`
  if (await record(dashboardId, key, type.kind, message, silent)) {
    const tasks: Promise<unknown>[] = []
    if (outboundEvent) {
      tasks.push(dispatchOutbound(dashboardId, outboundEvent, { title: message.title, body: message.body, amount, platform, orderId: order.externalId, status: order.status }))
    }
    if (!silent) tasks.push(sendPush({ ...message, tag: key }))
    await Promise.allSettled(tasks)
  }
}

/** Regra que agiu (ou falhou) na Meta. */
export async function notifyRule(dashboardId: string, key: string, title: string, body: string, url = '/regras') {
  const [settings, op] = await Promise.all([getSettings(), operation(dashboardId)])
  if (!op) return
  const message: Message = { title, body: [body, op.label].filter(Boolean).join(' · '), url }
  const silent = !settings.enabled || isQuiet(settings, op.hour)
  if (await record(dashboardId, key, 'rule', message, silent)) {
    await Promise.allSettled([
      dispatchOutbound(dashboardId, key.startsWith('stoploss-') ? 'stop_loss' : 'regra_executada', { title: message.title, body: message.body }),
      ...(!silent ? [sendPush({ ...message, tag: key })] : []),
    ])
  }
}

/** Resumo do dia. Pode ser chamado a vontade: cada horario sai uma vez por operacao. */
export async function sendDueSummaries() {
  const settings = await getSettings()
  if (!settings.summaryHours.length) return { summaries: 0 }
  const dashboards = await db.execute(settings.summaryDashboard === 'all'
    ? `SELECT id FROM dashboards`
    : { sql: `SELECT id FROM dashboards WHERE id = ?`, args: [settings.summaryDashboard] })
  let summaries = 0
  for (const { id } of typedRows<{ id: string }>(dashboards)) {
    const op = await operation(id)
    const hour = op && dueSummaryHour(settings.summaryHours, op.hour)
    if (!op || hour == null) continue
    const today = new Date(Date.now() + op.tz * 36e5).toISOString().slice(0, 10)
    const key = `summary-${today}-${hour}`
    const seen = await db.execute({ sql: `SELECT 1 FROM notifications WHERE dashboard_id = ? AND dedupe_key = ?`, args: [id, key] })
    if (seen.rows.length) continue
    const s = await getSummary(id, buildRange(today, today, op.tz))
    const money = (cents: number) => formatMoney(cents, op.currency)
    const message: Message = {
      title: `Resumo das ${hour}h${op.label ? ` · ${op.label}` : ''}`,
      body: `Faturamento ${money(s.revenue)} · Investimento ${money(s.spend)} · Lucro ${money(s.profit)} · ${s.ordersCount.approved} venda${s.ordersCount.approved === 1 ? '' : 's'}`,
      url: '/dashboard',
    }
    if (await record(id, key, 'summary', message, false)) {
      summaries++
      await sendPush({ ...message, tag: key })
    }
  }
  return { summaries }
}
