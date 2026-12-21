import { after, NextRequest, NextResponse } from 'next/server'
import { dashboardExists, db, newId } from '@/lib/db'
import { capiInsert, flushCapiQueue, hashEmail, hashPhone, type CapiEvent } from '@/lib/capi'
import { findOffer, listOffers, pixelsFor } from '@/lib/offer-config'
import { tickRules } from '@/lib/rules'
import { recordClone } from '@/lib/clones'
import { domainAllowed, landingKey, normalizeVisitorId } from '@/lib/attribution'
import { corsHeaders, firstPartyCookieHeaders } from '@/lib/first-party'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const reqHost = (req: NextRequest) => req.headers.get('x-forwarded-host') || req.headers.get('host')
const collectCors = (req: NextRequest) =>
  corsHeaders(req.headers.get('origin'), reqHost(req), { methods: 'POST, OPTIONS', allowHeaders: 'Content-Type' })

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: collectCors(req).headers })
}

/** Evento do script -> evento da Meta e a coluna do pixel que o habilita. Compra so entra pelo webhook. */
const EVENTS: Record<string, { name: CapiEvent['eventName']; flag: string } | null> = {
  page_view: { name: 'PageView', flag: 'send_page_view' },
  view_content: { name: 'ViewContent', flag: 'send_page_view' },
  initiate_checkout: { name: 'InitiateCheckout', flag: 'send_initiate_checkout' },
  lead: { name: 'Lead', flag: 'send_lead' },
  add_to_cart: { name: 'AddToCart', flag: 'send_add_to_cart' },
  identify: null,
}

const UTM_KEYS = ['src', 'sck', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const
const CLICK_KEYS = ['fbclid', 'gclid', 'ttclid'] as const

/** Um evento real tem menos de 4 KB. */
const MAX_BYTES = 16 * 1024
/** Por IP e por servidor: o script manda poucos eventos por visita. Abuso em volume fica para o firewall da Vercel. */
const PER_MINUTE = 120
const hits = new Map<string, { count: number; reset: number }>()
function tooMany(ip: string, now = Date.now()) {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
  const h = hits.get(ip)
  if (!h || h.reset <= now) { hits.set(ip, { count: 1, reset: now + 60e3 }); return false }
  return ++h.count > PER_MINUTE
}

/** Pixels de cada oferta por 1 minuto: cada visita perguntava de novo ao banco. */
const pixelCache = new Map<string, { at: number; rows: Promise<any[]> }>()
function cachedPixels(dashboardId: string, offerId: string | null) {
  const key = `${dashboardId}|${offerId ?? ''}`
  const hit = pixelCache.get(key)
  if (hit && hit.at > Date.now()) return hit.rows
  if (pixelCache.size > 500) pixelCache.clear()
  const rows = pixelsFor(dashboardId, offerId)
  pixelCache.set(key, { at: Date.now() + 60e3, rows })
  rows.catch(() => pixelCache.delete(key))
  return rows
}

const text = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const safeDecode = (v: string | null) => {
  if (!v) return null
  try { return text(decodeURIComponent(v), 120) } catch { return text(v, 120) }
}

async function offerOfPage(dashboardId: string, url: string | null): Promise<string | null> {
  const key = landingKey(url)
  if (!key) return null
  const hits = (await listOffers(dashboardId)).filter((o) => o.status === 'active' && landingKey(/^https?:\/\//i.test(o.pageUrl) ? o.pageUrl : `https://${o.pageUrl}`) === key)
  // Duas ofertas na mesma pagina: nao da pra escolher, fica sem oferta.
  return hits.length === 1 ? hits[0].id : null
}

export async function POST(req: NextRequest) {
  const cors = collectCors(req)
  const ip = req.headers.get('x-vercel-forwarded-for') || req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || null
  if (tooMany(ip || 'unknown')) return NextResponse.json({ ok: false }, { status: 429, headers: cors.headers })
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413, headers: cors.headers })
  let body: any
  try {
    // O tamanho declarado pode mentir: confere o que chegou de fato.
    const raw = await req.text()
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413, headers: cors.headers })
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false }, { status: 400, headers: cors.headers })
  }

  const dashboardId = text(body?.dashboardId, 64)
  const type = String(body?.type || '')
  if (!dashboardId || !Object.hasOwn(EVENTS, type)) return NextResponse.json({ ok: false }, { status: 400, headers: cors.headers })
  if (!(await dashboardExists(dashboardId))) return NextResponse.json({ ok: false }, { status: 404, headers: cors.headers })

  // Visita na pagina e sinal de anuncio rodando: aproveita para conferir as regras vencidas.
  after(() => tickRules())
  // Script geral (sem data-offer): a pagina cadastrada na oferta diz de qual oferta e a visita.
  const offerId = (await findOffer(dashboardId, text(body.offerId, 64)))?.id
    ?? (await offerOfPage(dashboardId, text(body.url, 2000)))

  const ua = text(req.headers.get('user-agent'))
  const userIn = body?.user && typeof body.user === 'object' ? body.user : {}
  const country = text(userIn.country, 64) || req.headers.get('x-vercel-ip-country') || req.headers.get('cf-ipcountry')
  const city = text(userIn.city, 120) || safeDecode(req.headers.get('x-vercel-ip-city'))
  const state = text(userIn.state, 64) || text(req.headers.get('x-vercel-ip-country-region'), 64)
  const zip = text(userIn.zip, 32)
  const email = text(userIn.email, 200)
  const phone = text(userIn.phone, 40)
  const fullName = text(userIn.name, 160)
  const firstName = text(userIn.firstName, 80) || (fullName ? fullName.split(/\s+/)[0] : null)
  const lastName = text(userIn.lastName, 120) || (fullName ? fullName.split(/\s+/).slice(1).join(' ') || null : null)

  const currency = text(body.currency, 8) || 'BRL'
  const valueCents =
    typeof body.valueCents === 'number' && Number.isFinite(body.valueCents)
      ? Math.round(body.valueCents)
      : typeof body.value === 'number' && Number.isFinite(body.value)
        ? Math.round(body.value * 100)
        : undefined
  const contentName = text(body.contentName, 200)
  const contentIds = Array.isArray(body.contentIds)
    ? (body.contentIds.map((x: unknown) => text(x, 120)).filter(Boolean).slice(0, 20) as string[])
    : null

  const emailHash = email ? hashEmail(email) : null
  const phoneHash = phone ? hashPhone(phone, country, currency) : null

  const visitorId = normalizeVisitorId(body.visitorId)
  const sessionId = text(body.sessionId, 64)
  const url = text(body.url, 2000)
  const eventId = text(body.eventId, 100) || newId()
  const fbp = text(body.fbp, 200)
  const fbc = text(body.fbc)
  const utms = Object.fromEntries(UTM_KEYS.map((k) => [k, text(body.utms?.[k])]))
  const clicks = Object.fromEntries(CLICK_KEYS.map((k) => [k, text(body.clickIds?.[k])]))
  // ISO, igual aos pedidos: datetime('now') usa espaco no lugar do "T" e some dos filtros por periodo.
  const now = new Date().toISOString()

  // Pagina fora dos dominios liberados nos pixels: ninguem da operacao instalou o script la.
  const mapped = EVENTS[type]
  const pixels = await cachedPixels(dashboardId, offerId)
  if (pixels.length && pixels.every((p) => String(p.allowed_domain ?? '').trim()) && !pixels.some((p) => domainAllowed(p.allowed_domain, url))) {
    after(() => recordClone(dashboardId, offerId, String(pixels[0]?.id ?? ''), url, now))
    return NextResponse.json({ ok: false }, { status: 403, headers: cors.headers })
  }

  // Um registro por sessao e por clique: um anuncio novo na mesma sessao e outro ponto da jornada.
  const writes: { sql: string; args: any[] }[] = []
  let insertedVisit = false
  if (type === 'page_view' && visitorId && sessionId) {
    const last: any = (await db.execute({
      sql: `SELECT utm_campaign, utm_content, fbclid, gclid, ttclid, offer_id FROM visits
            WHERE dashboard_id = ? AND visitor_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT 1`,
      args: [dashboardId, visitorId, sessionId],
    })).rows[0]
    const touch = [utms.utm_campaign, utms.utm_content, clicks.fbclid, clicks.gclid, clicks.ttclid, offerId]
    const same = last && touch.join('|') === [last.utm_campaign, last.utm_content, last.fbclid, last.gclid, last.ttclid, last.offer_id].join('|')
    if (!same) {
      insertedVisit = true
      writes.push({
        sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, landing_url, referrer,
                                  src, sck, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                                  fbclid, gclid, ttclid, fbp, fbc, ip, user_agent, country, created_at, offer_id,
                                  city, state, zip, email_hash, phone_hash)
              VALUES (?,?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?)`,
        args: [
          newId(), dashboardId, visitorId, sessionId, url, text(body.referrer, 2000),
          ...UTM_KEYS.map((k) => utms[k]), ...CLICK_KEYS.map((k) => clicks[k]),
          fbp, fbc, ip, ua, country, now, offerId,
          city, state, zip, emailHash, phoneHash,
        ],
      })
    }
  }

  // Enriquece a visita existente quando identify/lead/checkout/pageview repetido traz hash ou localizacao.
  if (!insertedVisit && visitorId && (emailHash || phoneHash || text(userIn.city, 120) || text(userIn.state, 64) || zip)) {
    const since30m = new Date(Date.now() - 30 * 60e3).toISOString()
    writes.push({
      sql: `UPDATE visits
            SET city = COALESCE(?, city),
                state = COALESCE(?, state),
                zip = COALESCE(?, zip),
                email_hash = COALESCE(?, email_hash),
                phone_hash = COALESCE(?, phone_hash)
            WHERE dashboard_id = ? AND visitor_id = ? AND (session_id = ? OR created_at >= ?)`,
      args: [city, state, zip, emailHash, phoneHash, dashboardId, visitorId, sessionId || '', since30m],
    })
  }

  if (type !== 'identify') {
    writes.push({
      sql: `INSERT INTO events (id, dashboard_id, visitor_id, session_id, type, url, value_cents, currency, event_id, created_at, offer_id)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      args: [newId(), dashboardId, visitorId, sessionId, type, url, valueCents ?? 0, valueCents != null ? currency : null, eventId, now, offerId],
    })
  }

  // Espelha no server-side com o mesmo event_id do pixel do navegador.
  const targets = mapped && body.skipCapi !== true ? pixels.filter((p) => p[mapped.flag] && domainAllowed(p.allowed_domain, url)) : []
  for (const p of targets) {
    writes.push(capiInsert(dashboardId, String(p.id), {
      eventName: mapped!.name, eventId, eventTime: Math.floor(Date.now() / 1000), sourceUrl: url,
      valueCents, currency: valueCents != null ? currency : undefined,
      contentName, contentIds: contentIds?.length ? contentIds : null,
      contentType: contentIds?.length ? 'product' : undefined,
      email, phone, firstName, lastName, city, state, zip,
      ip, userAgent: ua, country, fbp, fbc, visitorId,
    }))
  }
  // Visita, evento e fila numa viagem so ao banco.
  if (writes.length) await db.batch(writes, 'write')
  if (targets.length) after(() => flushCapiQueue(20).catch((e) => console.error('CAPI:', e?.message)))

  const res = NextResponse.json({ ok: true }, { headers: cors.headers })
  if (cors.same) {
    for (const cookie of firstPartyCookieHeaders(cors.rootDomain, cors.secure, { visitorId, fbp, fbc })) {
      res.headers.append('Set-Cookie', cookie)
    }
  }
  return res
}
