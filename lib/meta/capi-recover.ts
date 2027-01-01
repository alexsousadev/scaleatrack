import { db, initDb, newId } from '../db'
import { typedRows, type DbRow } from '../db/query'
import type { OrderRow, PixelRow, VisitRow } from '../db/types'
import { capiInsert, flushCapiQueue, hashEmail, hashPhone, type CapiEvent } from './capi'
import { offerOfSale, pixelAllowed, pixelsFor } from '../offers/offer-config'
import { offerResolver } from '../offers/offers'

const SEVEN_DAYS_SEC = 7 * 86400

async function resolveVisit(dashboardId: string, opts: {
  visitorId?: string | null
  email?: string | null
  phone?: string | null
  country?: string | null
  currency?: string | null
  createdAt?: string | null
}): Promise<VisitRow | null> {
  const baseMs = opts.createdAt ? Date.parse(opts.createdAt) : Date.now()
  const safeMs = Number.isFinite(baseMs) ? baseMs : Date.now()
  const upper = new Date(safeMs + 600e3).toISOString()
  const lower30d = new Date(safeMs - 30 * 864e5).toISOString()

  if (opts.visitorId) {
    const r = await db.execute({
      sql: `SELECT * FROM visits WHERE dashboard_id = ? AND visitor_id = ? AND created_at <= ?
            ORDER BY (utm_campaign IS NOT NULL OR fbclid IS NOT NULL) DESC, created_at DESC LIMIT 1`,
      args: [dashboardId, opts.visitorId, upper],
    })
    if (r.rows[0]) return typedRows<VisitRow>(r)[0]
  }
  const emailHash = opts.email ? hashEmail(opts.email) : null
  if (emailHash) {
    const r = await db.execute({
      sql: `SELECT * FROM visits WHERE dashboard_id = ? AND email_hash = ? AND created_at BETWEEN ? AND ?
            ORDER BY (utm_campaign IS NOT NULL OR fbclid IS NOT NULL) DESC, created_at DESC LIMIT 1`,
      args: [dashboardId, emailHash, lower30d, upper],
    })
    if (r.rows[0]) return typedRows<VisitRow>(r)[0]
  }
  const phoneHash = opts.phone ? hashPhone(opts.phone, opts.country, opts.currency) : null
  if (phoneHash) {
    const r = await db.execute({
      sql: `SELECT * FROM visits WHERE dashboard_id = ? AND phone_hash = ? AND created_at BETWEEN ? AND ?
            ORDER BY (utm_campaign IS NOT NULL OR fbclid IS NOT NULL) DESC, created_at DESC LIMIT 1`,
      args: [dashboardId, phoneHash, lower30d, upper],
    })
    if (r.rows[0]) return typedRows<VisitRow>(r)[0]
  }
  return null
}

async function upsertCapiEvent(dashboardId: string, pixelId: string, event: CapiEvent): Promise<'queued' | 'already_sent'> {
  const existing = typedRows<{ id: string; status: string }>(await db.execute({
    sql: `SELECT id, status FROM capi_queue WHERE pixel_id = ? AND event_name = ? AND event_id = ? LIMIT 1`,
    args: [pixelId, event.eventName, event.eventId],
  }))[0]
  if (existing?.status === 'sent') return 'already_sent'
  if (existing) {
    await db.execute({
      sql: `UPDATE capi_queue SET payload = ?, status = 'pending', attempts = 0, last_error = NULL, next_attempt_at = datetime('now') WHERE id = ?`,
      args: [JSON.stringify(event), existing.id],
    })
    return 'queued'
  }
  await db.execute(capiInsert(dashboardId, pixelId, event))
  return 'queued'
}

async function ensureIcEventRow(dashboardId: string, opts: {
  eventId: string
  visitorId?: string | null
  url?: string | null
  valueCents?: number
  currency?: string
  eventTimeSec: number
  offerId?: string | null
}) {
  const exists = (await db.execute({
    sql: `SELECT 1 FROM events WHERE dashboard_id = ? AND event_id = ? LIMIT 1`,
    args: [dashboardId, opts.eventId],
  })).rows[0]
  if (exists) return
  await db.execute({
    sql: `INSERT INTO events (id, dashboard_id, visitor_id, session_id, type, url, value_cents, currency, event_id, created_at, offer_id)
          VALUES (?,?,?,NULL,'initiate_checkout',?,?,?,?,?,?)`,
    args: [
      newId(), dashboardId, opts.visitorId ?? null, opts.url ?? null,
      opts.valueCents ?? 0, opts.valueCents != null ? opts.currency || 'BRL' : null,
      opts.eventId, new Date(opts.eventTimeSec * 1000).toISOString(), opts.offerId ?? null,
    ],
  })
}

async function readQueueResult(tracked: { pixelId: string; eventName: string; eventId: string }[]) {
  let sent = 0
  let failed = 0
  const errors: string[] = []
  for (const item of tracked) {
    const r = typedRows<DbRow>(await db.execute({
      sql: `SELECT status, last_error FROM capi_queue WHERE pixel_id = ? AND event_name = ? AND event_id = ? LIMIT 1`,
      args: [item.pixelId, item.eventName, item.eventId],
    }))[0]
    if (r?.status === 'sent') sent++
    else {
      failed++
      if (r?.last_error && !errors.includes(String(r.last_error))) errors.push(String(r.last_error))
    }
  }
  return { sent, failed, errors }
}

async function filterReadyPixels<P extends { id: string }>(pixels: P[]) {
  if (!pixels.length) return { ready: [] as P[], noToken: false }
  const ids = JSON.stringify(pixels.map((p) => String(p.id)))
  const t = await db.execute({
    sql: `SELECT DISTINCT pixel_id FROM pixel_targets WHERE pixel_id IN (SELECT value FROM json_each(?)) AND capi_token IS NOT NULL AND capi_token <> ''`,
    args: [ids],
  })
  const hasToken = new Set(t.rows.map((r) => String(r.pixel_id)))
  const ready = pixels.filter((p) => hasToken.has(String(p.id)))
  return { ready, noToken: ready.length === 0 }
}

export async function recoverOrderCapi(
  dashboardId: string,
  orderId: string,
  events: ('InitiateCheckout' | 'Purchase')[],
): Promise<{ ok: boolean; sent?: number; alreadySent?: number; failed?: number; errors?: string[]; error?: string }> {
  await initDb()
  const o = typedRows<OrderRow>(await db.execute({
    sql: `SELECT * FROM orders WHERE id = ? AND dashboard_id = ? LIMIT 1`,
    args: [orderId, dashboardId],
  }))[0]
  if (!o) return { ok: false, error: 'Pedido não encontrado.' }

  const rawTime = o.approved_at || o.created_at
  const eventTime = Math.floor(Date.parse(String(rawTime)) / 1000)
  if (!Number.isFinite(eventTime)) return { ok: false, error: 'Data do pedido inválida.' }
  if (Date.now() / 1000 - eventTime > SEVEN_DAYS_SEC) {
    return { ok: false, error: 'A Meta recusa eventos com mais de 7 dias.' }
  }

  const [itemsRes, parentRes, visit] = await Promise.all([
    db.execute({ sql: `SELECT product_id, product_name, quantity, is_bump FROM order_items WHERE order_id = ?`, args: [orderId] }),
    o.parent_id
      ? db.execute({ sql: `SELECT product_name FROM order_items WHERE order_id = ? AND is_bump = 0 LIMIT 1`, args: [o.parent_id] })
      : Promise.resolve({ rows: [] as unknown[] }),
    resolveVisit(dashboardId, {
      visitorId: o.visitor_id,
      email: o.customer_email,
      phone: o.customer_phone,
      country: o.customer_country,
      currency: o.currency,
      createdAt: o.created_at,
    }),
  ])

  const items = typedRows<{ product_id: string | null; product_name: string; quantity: number; is_bump: number }>(itemsRes)
  const main = items.find((i) => !Number(i.is_bump)) ?? items[0]
  const parentProduct = parentRes.rows[0] ? String((parentRes.rows[0] as { product_name?: unknown }).product_name) : null
  let offerId = await offerOfSale(dashboardId, parentProduct ?? main?.product_name, visit?.offer_id)
  if (!offerId && o.campaign_id) {
    const resolver = await offerResolver(dashboardId)
    const offerName = resolver.ofCampaign(String(o.campaign_id))
    if (offerName) offerId = resolver.idOf(offerName)
  }
  const candidates = await pixelsFor(dashboardId, offerId)
  if (!candidates.length) return { ok: false, error: 'Nenhum pixel ativo encontrado para esta oferta.' }

  const allowed = candidates.filter((p) => pixelAllowed(p, visit?.landing_url))
  if (!allowed.length) return { ok: false, error: 'Domínio da página fora dos domínios autorizados no pixel.' }

  const { ready, noToken } = await filterReadyPixels(allowed)
  if (noToken) return { ok: false, error: 'Pixel sem token da API de Conversões.' }

  const name = String(o.customer_name || '').trim()
  const contentIds = items.map((i) => String(i.product_id || i.product_name || '')).filter(Boolean).slice(0, 20)
  const numItems = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0) || 1
  const want = [...new Set(events.filter((e): e is 'InitiateCheckout' | 'Purchase' => e === 'InitiateCheckout' || e === 'Purchase'))]
  if (!want.length) return { ok: false, error: 'Nenhum evento informado.' }

  let alreadySent = 0
  const tracked: { pixelId: string; eventName: string; eventId: string }[] = []

  for (const eventName of want) {
    if (eventName === 'Purchase' && o.status !== 'paid') continue
    const evTime = eventName === 'InitiateCheckout' ? Math.max(1, eventTime - 120) : eventTime
    const eventId = eventName === 'InitiateCheckout' ? `${o.platform}-ic-${o.external_id}` : `${o.platform}-${o.external_id}`

    for (const p of ready) {
      const valueCents = p.send_value_type === 'no_value' ? undefined : p.send_value_type === 'gross' ? Number(o.gross_cents) : Number(o.net_cents)
      const status = await upsertCapiEvent(dashboardId, String(p.id), {
        eventName,
        eventId,
        eventTime: evTime,
        sourceUrl: visit?.landing_url ?? null,
        valueCents,
        currency: o.currency || 'BRL',
        orderId: eventName === 'Purchase' ? String(o.external_id) : null,
        contentIds: contentIds.length ? contentIds : null,
        contentName: main?.product_name ? String(main.product_name) : null,
        contentType: 'product',
        numItems,
        email: o.customer_email ?? null,
        phone: o.customer_phone ?? null,
        firstName: name ? name.split(/\s+/)[0] : null,
        lastName: name ? name.split(/\s+/).slice(1).join(' ') || null : null,
        city: visit?.city ?? null,
        state: visit?.state ?? null,
        zip: visit?.zip ?? null,
        country: o.customer_country ?? visit?.country ?? null,
        ip: visit?.user_agent ? visit.ip : o.customer_ip ?? null,
        userAgent: visit?.user_agent ?? null,
        fbp: visit?.fbp ?? o.fbp ?? null,
        fbc: visit?.fbc ?? o.fbc ?? null,
        visitorId: o.visitor_id ?? visit?.visitor_id ?? null,
      })
      if (status === 'already_sent') alreadySent++
      else tracked.push({ pixelId: String(p.id), eventName, eventId })
    }

    if (eventName === 'InitiateCheckout') {
      await ensureIcEventRow(dashboardId, {
        eventId,
        visitorId: o.visitor_id ?? visit?.visitor_id ?? null,
        url: visit?.landing_url ?? null,
        valueCents: Number(o.net_cents || 0),
        currency: o.currency || 'BRL',
        eventTimeSec: evTime,
        offerId: visit?.offer_id ?? offerId,
      })
    }
  }

  if (!tracked.length && alreadySent > 0) {
    return { ok: true, sent: 0, alreadySent, failed: 0, errors: [] }
  }
  await flushCapiQueue(20)
  const result = await readQueueResult(tracked)
  return { ok: result.failed === 0, sent: result.sent, alreadySent, failed: result.failed, errors: result.errors }
}

export async function recoverManualCapi(dashboardId: string, input: {
  eventName: string
  pixelId?: string | null
  eventTimeIso?: string | null
  email?: string | null
  phone?: string | null
  name?: string | null
  valueCents?: number
  currency?: string
  productName?: string | null
  sourceUrl?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
  country?: string | null
}): Promise<{ ok: boolean; sent?: number; failed?: number; errors?: string[]; error?: string }> {
  await initDb()
  const eventName = input.eventName === 'Purchase' ? 'Purchase' : input.eventName === 'InitiateCheckout' ? 'InitiateCheckout' : null
  if (!eventName) return { ok: false, error: 'Evento inválido (use InitiateCheckout ou Purchase).' }

  const email = String(input.email || '').trim() || null
  const phone = String(input.phone || '').trim() || null
  if (!email && !phone) return { ok: false, error: 'Informe pelo menos e-mail ou telefone do cliente.' }

  const parsedMs = input.eventTimeIso ? Date.parse(String(input.eventTimeIso)) : Date.now()
  if (!Number.isFinite(parsedMs)) return { ok: false, error: 'Data e hora inválidas.' }
  const nowSec = Math.floor(Date.now() / 1000)
  const eventTime = Math.min(Math.floor(parsedMs / 1000), nowSec)
  if (nowSec - eventTime > SEVEN_DAYS_SEC) {
    return { ok: false, error: 'A Meta recusa eventos com mais de 7 dias.' }
  }

  const pixelRes = input.pixelId
    ? await db.execute({ sql: `SELECT * FROM pixels WHERE dashboard_id = ? AND id = ? AND enabled = 1`, args: [dashboardId, String(input.pixelId)] })
    : await db.execute({ sql: `SELECT * FROM pixels WHERE dashboard_id = ? AND enabled = 1`, args: [dashboardId] })
  const candidates = typedRows<PixelRow>(pixelRes)
  if (!candidates.length) return { ok: false, error: 'Nenhum pixel ativo encontrado.' }

  const { ready, noToken } = await filterReadyPixels(candidates)
  if (noToken) return { ok: false, error: 'Pixel sem token da API de Conversões.' }

  const visit = await resolveVisit(dashboardId, {
    email,
    phone,
    country: input.country,
    currency: input.currency || 'BRL',
    createdAt: new Date(eventTime * 1000).toISOString(),
  })

  const fullName = String(input.name || '').trim()
  const currency = String(input.currency || 'BRL').trim().toUpperCase() || 'BRL'
  const valueCents = typeof input.valueCents === 'number' && Number.isFinite(input.valueCents) && input.valueCents >= 0 ? Math.round(input.valueCents) : undefined
  const productName = String(input.productName || '').trim() || null
  const sourceUrl = String(input.sourceUrl || '').trim() || visit?.landing_url || null
  const eventId = `manual-${eventName.toLowerCase()}-${newId()}`

  const tracked: { pixelId: string; eventName: string; eventId: string }[] = []
  for (const p of ready) {
    await db.execute(capiInsert(dashboardId, String(p.id), {
      eventName,
      eventId,
      eventTime,
      sourceUrl,
      valueCents,
      currency: valueCents != null ? currency : undefined,
      contentName: productName,
      contentIds: productName ? [productName] : null,
      contentType: productName ? 'product' : undefined,
      email,
      phone,
      firstName: fullName ? fullName.split(/\s+/)[0] : null,
      lastName: fullName ? fullName.split(/\s+/).slice(1).join(' ') || null : null,
      city: String(input.city || '').trim() || visit?.city || null,
      state: String(input.state || '').trim() || visit?.state || null,
      zip: String(input.zip || '').trim() || visit?.zip || null,
      country: String(input.country || '').trim() || visit?.country || null,
      ip: visit?.ip ?? null,
      userAgent: visit?.user_agent ?? null,
      fbp: visit?.fbp ?? null,
      fbc: visit?.fbc ?? null,
      visitorId: visit?.visitor_id ?? null,
    }))
    tracked.push({ pixelId: String(p.id), eventName, eventId })
  }

  if (eventName === 'InitiateCheckout') {
    await ensureIcEventRow(dashboardId, {
      eventId,
      visitorId: visit?.visitor_id ?? null,
      url: sourceUrl,
      valueCents,
      currency,
      eventTimeSec: eventTime,
      offerId: visit?.offer_id ?? null,
    })
  }

  await flushCapiQueue(20)
  const result = await readQueueResult(tracked)
  return { ok: result.failed === 0, sent: result.sent, failed: result.failed, errors: result.errors }
}
