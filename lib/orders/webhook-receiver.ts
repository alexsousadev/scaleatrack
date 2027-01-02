import { createHmac } from 'crypto'
import { errMessage } from '../errors'
import { typedRows } from '../db/query'
import type { WebhookRow } from '../db/types'
import type { DbRow } from '../db/query'
import { after, NextRequest, NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { normalize } from '@/lib/orders/adapters'
import { ingestOrder } from '@/lib/orders/orders'
import { integrationPlatform } from '@/lib/orders/integration-platform'
import { enqueueCapi, flushCapiQueue } from '@/lib/meta/capi'
import { offerOfSale, pixelAllowed, pixelsFor } from '@/lib/offers/offer-config'
import { offerResolver } from '@/lib/offers/offers'
import { notifyOrder } from '@/lib/notifications/notifications'
import { tickRules } from '@/lib/rules/rules'
import { sameText } from '@/lib/auth/auth-token'
import { unseal } from '@/lib/auth/secret-box'
import { clientIp, createMemoryRateLimiter } from '@/lib/http/rate-limit'
import { payloadSample, unknownEvent } from '@/lib/orders/webhook-sample'

type WebhookPayload = {
  payload: any
  rawText?: string
  validationOnly: boolean
  invalidJson: boolean
}

const MAX_WEBHOOK_BYTES = 256 * 1024
const authFailLimit = createMemoryRateLimiter(30, 15 * 60_000, 5000)

async function readWebhookPayload(req: NextRequest): Promise<WebhookPayload> {
  if (Number(req.headers.get('content-length') || 0) > MAX_WEBHOOK_BYTES) return { payload: null, validationOnly: false, invalidJson: true }
  const raw = await req.text()
  if (raw.length > MAX_WEBHOOK_BYTES) return { payload: null, validationOnly: false, invalidJson: true }
  if (!raw.trim()) return { payload: null, validationOnly: true, invalidJson: false }

  const contentType = req.headers.get('content-type') || ''
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return { payload: Object.fromEntries(new URLSearchParams(raw)), rawText: raw, validationOnly: false, invalidJson: false }
  }

  try {
    return { payload: JSON.parse(raw), rawText: raw, validationOnly: false, invalidJson: false }
  } catch {
    return { payload: null, rawText: raw, validationOnly: false, invalidJson: true }
  }
}

type ApiTokenHook = { id: string; dashboard_id: string; enabled: number; name: string; platform: string; currency: string | null }

/** Conta os avisos por evento. Guarda so o nome do evento, nunca os dados do cliente. */
async function logWebhook(hookId: string, dashboardId: string, platform: string, payload: unknown, result: string, unknown?: string | null) {
  const isAuthError = result === 'secret_error'
  const p = (payload ?? {}) as { event?: unknown; type?: unknown; status?: unknown }
  const event = isAuthError ? '_auth_error' : (unknown ?? String(p.event ?? p.type ?? p.status ?? 'sem nome').slice(0, 60))
  const sample = isAuthError ? null : (unknown ? payloadSample(payload) : null)
  await db.execute({
    sql: `INSERT INTO webhook_log (hook_id, dashboard_id, platform, event, result, total, last_at, sample) VALUES (?,?,?,?,?,1,datetime('now'),?)
          ON CONFLICT (hook_id, event) DO UPDATE SET result = excluded.result, total = total + 1, last_at = excluded.last_at, sample = COALESCE(excluded.sample, webhook_log.sample)`,
    args: [hookId, dashboardId, platform, event, result, sample],
  }).catch((e) => console.warn('Registro do webhook:', errMessage(e)))
}

async function findWebhook(platform: string, webhookId: string) {
  await initDb()
  if (webhookId.startsWith('lt_')) {
    const result = await db.execute({
      sql: `SELECT id, dashboard_id, enabled, name, platform, currency FROM api_tokens WHERE token = ?`,
      args: [webhookId],
    })
    const token = typedRows<ApiTokenHook>(result)[0]
    if (!token || !token.enabled) {
      return { response: NextResponse.json({ ok: false, error: 'URL invalida' }, { status: 404 }) }
    }
    const configured = integrationPlatform(token.platform, token.name)
    if (platform !== 'generic' && platform !== configured) return { response: NextResponse.json({ error: 'plataforma divergente' }, { status: 400 }) }
    return { hook: { ...token, platform: 'generic', adapter: configured, secret: null, apiTokenId: token.id } }
  }
  const hook = await db.execute({ sql: `SELECT * FROM webhooks WHERE id = ?`, args: [webhookId] })
  const h = typedRows<WebhookRow & { currency: string | null }>(hook)[0]

  if (!h || !h.enabled) return { response: NextResponse.json({ ok: false, error: 'webhook invalido' }, { status: 404 }) }
  if (h.platform !== platform && integrationPlatform(h.platform, h.name) !== platform) return { response: NextResponse.json({ ok: false, error: 'plataforma divergente' }, { status: 400 }) }

  return { hook: { ...h, adapter: undefined as string | undefined, apiTokenId: undefined as string | undefined } }
}

export async function validateWebhookEndpoint(platform: string, webhookId: string) {
  if (!webhookId) return NextResponse.json({ ok: false, error: 'id ausente' }, { status: 400 })

  const { response } = await findWebhook(platform, webhookId)
  if (response) return response

  return NextResponse.json({ ok: true, endpoint: 'webhook' })
}

export async function handleWebhookPost(req: NextRequest, platform: string, webhookId: string) {
  if (!webhookId) return NextResponse.json({ ok: false, error: 'id ausente' }, { status: 400 })

  const { hook: h, response } = await findWebhook(platform, webhookId)
  if (response) return response

  const { payload, rawText, validationOnly, invalidJson } = await readWebhookPayload(req)
  if (validationOnly) return NextResponse.json({ ok: true, endpoint: 'webhook' })
  if (invalidJson) return NextResponse.json({ ok: true, ignored: 'payload_nao_json' })

  const adapter = h.adapter || integrationPlatform(h.platform, h.name)
  const hookId = h.apiTokenId ? `token:${h.id}` : `webhook:${h.id}`
  const log = (result: string, unknown?: string | null) => logWebhook(hookId, h.dashboard_id, adapter, payload, result, unknown)

  if (h.secret) {
    const secret = unseal(h.secret)
    const got = (adapter === 'hotmart' ? req.headers.get('x-hotmart-hottok') : null) || req.headers.get('x-webhook-secret') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || payload?.secret
    const directOk = sameText(String(got ?? ''), secret)
    const sig = (req.headers.get('x-cakto-signature') || req.headers.get('x-webhook-signature') || '').trim().replace(/^sha256=/i, '').toLowerCase()
    const hmacOk = Boolean(sig && rawText && sameText(sig, createHmac('sha256', secret).update(rawText).digest('hex')))
    if (!directOk && !hmacOk) {
      if (authFailLimit(`${clientIp(req.headers) || 'unknown'}:${hookId}`)) {
        return NextResponse.json({ ok: false, error: 'muitas tentativas' }, { status: 429 })
      }
      await logWebhook(hookId, h.dashboard_id, adapter, null, 'secret_error')
      return NextResponse.json({ ok: false, error: 'segredo invalido' }, { status: 401 })
    }
  }

  if (h.apiTokenId) {
    await db.execute({ sql: `UPDATE api_tokens SET last_used_at = datetime('now') WHERE id = ?`, args: [h.apiTokenId] })
  }
  let order: ReturnType<typeof normalize>
  try {
    order = normalize(adapter, payload)
  } catch (e) {
    await log('error')
    throw e
  }
  await log(order?.status ?? 'ignored', order ? null : unknownEvent(payload))
  if (!order) return NextResponse.json({ ok: true, ignored: true })

  const saleType = req.nextUrl.searchParams.get('saleType')
  if (saleType === 'affiliate' || saleType === 'co-producer') order.saleType = saleType
  if (req.nextUrl.searchParams.get('ignoreRecurrence') === 'true' && order.isRecurring) {
    return NextResponse.json({ ok: true, ignored: 'recorrencia' })
  }

  const result = await ingestOrder(h.dashboard_id, h.platform, order, payload, {
    id: hookId,
    name: h.name || adapter,
    currency: h.currency,
  })

  // Venda ignorada a mao (teste) nao dispara pixel nem aviso de novo.
  const orderPlatform = result.platform
  const kept = await db.execute({ sql: `SELECT status FROM orders WHERE dashboard_id = ? AND platform = ? AND external_id = ?`, args: [h.dashboard_id, orderPlatform, order.externalId] })
  if ((kept.rows[0] as DbRow)?.status === 'ignored') return NextResponse.json({ ok: true, ignored: 'venda_ignorada' })

  const wantPending = order.status === 'waiting_payment'
  const main = order.items.find((i) => !i.isBump) ?? order.items[0]
  let offerId = await offerOfSale(h.dashboard_id, result.parentProduct ?? main?.productName, result.visit?.offer_id)
  if (!offerId && result.campaignId) {
    const resolver = await offerResolver(h.dashboard_id)
    const offerName = resolver.ofCampaign(String(result.campaignId))
    if (offerName) offerId = resolver.idOf(offerName)
  }
  const pixels = await pixelsFor(h.dashboard_id, offerId)
  // A Meta recusa eventos com mais de 7 dias (a Hotmart reenvia vendas antigas).
  const eventTime = Math.floor(new Date(order.approvedAt || order.createdAt).getTime() / 1000)
  const tooOld = Date.now() / 1000 - eventTime > 7 * 86400
  const visit = result.visit
  const contentIds = order.items.map((i) => String(i.productId || i.productName)).filter(Boolean).slice(0, 20)
  const numItems = order.items.reduce((sum, i) => sum + (i.quantity || 1), 0) || 1
  const icEventId = `${orderPlatform}-ic-${order.externalId}`
  const orderMs = Date.parse(order.createdAt)
  const safeOrderMs = Number.isFinite(orderMs) ? orderMs : Date.now()
  const baseEventData = {
    sourceUrl: visit?.landing_url,
    currency: order.currency || 'BRL',
    contentIds: contentIds.length ? contentIds : null,
    contentName: main?.productName || null,
    contentType: 'product',
    numItems,
    email: order.customerEmail,
    phone: order.customerPhone,
    firstName: order.customerName?.trim().split(/\s+/)[0] || null,
    lastName: order.customerName?.trim().split(/\s+/).slice(1).join(' ') || null,
    city: order.customerCity ?? visit?.city ?? null,
    state: order.customerState ?? visit?.state ?? null,
    zip: order.customerZip ?? visit?.zip ?? null,
    country: order.customerCountry ?? visit?.country ?? null,
    // IP e navegador precisam ser do mesmo aparelho: ou os dois da visita, ou os dois do checkout.
    ip: visit?.user_agent ? visit.ip : order.customerIp,
    userAgent: visit?.user_agent ?? order.userAgent,
    fbp: visit?.fbp ?? order.fbp,
    fbc: visit?.fbc ?? order.fbc,
    visitorId: result.visitorId,
  }
  const hasVisitorIc =
    !tooOld && !result.stale && (order.status === 'paid' || wantPending) && result.visitorId
      ? !!(await db.execute({
          sql: `SELECT 1 FROM events WHERE dashboard_id = ? AND type = 'initiate_checkout' AND visitor_id = ?
                  AND created_at BETWEEN ? AND ? LIMIT 1`,
          args: [h.dashboard_id, result.visitorId, new Date(safeOrderMs - 864e5).toISOString(), new Date(safeOrderMs + 600e3).toISOString()],
        })).rows[0]
      : false

  for (const p of tooOld || result.stale ? [] : pixels) {
    // Com a pagina de origem conhecida, a compra vai so pro pixel daquele dominio.
    if (!pixelAllowed(p, visit?.landing_url)) continue
    const valueCents =
      p.send_value_type === 'no_value' ? undefined : p.send_value_type === 'gross' ? order.grossCents : order.netCents

    // Backfill de IC: se a venda ou checkout pendente chegou sem IC no navegador, registra server-side.
    if ((order.status === 'paid' || wantPending) && p.send_initiate_checkout && !hasVisitorIc) {
      const existingIc = (await db.execute({
        sql: `SELECT 1 FROM capi_queue WHERE pixel_id = ? AND event_name = 'InitiateCheckout' AND event_id = ? LIMIT 1`,
        args: [String(p.id), icEventId],
      })).rows[0]
      if (!existingIc) {
        const icTime = Math.max(1, eventTime - 120)
        await enqueueCapi(h.dashboard_id, String(p.id), {
          eventName: 'InitiateCheckout',
          eventId: icEventId,
          eventTime: icTime,
          valueCents,
          ...baseEventData,
        })
        const hasIcRow = (await db.execute({
          sql: `SELECT 1 FROM events WHERE dashboard_id = ? AND event_id = ? LIMIT 1`,
          args: [h.dashboard_id, icEventId],
        })).rows[0]
        if (!hasIcRow) {
          await db.execute({
            sql: `INSERT INTO events (id, dashboard_id, visitor_id, session_id, type, url, value_cents, currency, event_id, created_at, offer_id)
                  VALUES (?,?,?,NULL,'initiate_checkout',?,?,?,?,?,?)`,
            args: [newId(), h.dashboard_id, result.visitorId ?? null, visit?.landing_url ?? null, valueCents ?? 0, valueCents != null ? order.currency || 'BRL' : null, icEventId, new Date(icTime * 1000).toISOString(), visit?.offer_id ?? null],
          })
        }
      }
    }

    const sendsPendingAsPurchase = p.send_purchase_type === 'paid_and_pending_sales'
    const sendsPendingAsPaymentInfo = p.send_purchase_type === 'paid_plus_payment_info'

    let eventName: 'Purchase' | 'AddPaymentInfo' | null = null
    if (order.status === 'paid') eventName = 'Purchase'
    else if (wantPending && sendsPendingAsPurchase) eventName = 'Purchase'
    else if (wantPending && sendsPendingAsPaymentInfo) eventName = 'AddPaymentInfo'
    if (!eventName) continue

    await enqueueCapi(h.dashboard_id, String(p.id), {
      eventName,
      eventId: eventName === 'AddPaymentInfo' ? `${orderPlatform}-pi-${order.externalId}` : `${orderPlatform}-${order.externalId}`,
      eventTime,
      valueCents,
      orderId: order.externalId,
      ...baseEventData,
    })
  }

  after(() => tickRules())
  if (!result.stale) after(() => notifyOrder(h.dashboard_id, orderPlatform, order).catch((e) => console.error('Aviso:', e?.message)))
  after(() => flushCapiQueue(20).catch((e) => console.error('CAPI:', e?.message)))

  return NextResponse.json({ ok: true, orderId: result.orderId, trafficSource: result.trafficSource })
}

export async function handleWebhookHead(platform: string, webhookId: string) {
  if (!webhookId) return new NextResponse(null, { status: 400 })

  const { response } = await findWebhook(platform, webhookId)
  if (response) return new NextResponse(null, { status: response.status })

  return new NextResponse(null, { status: 200 })
}
