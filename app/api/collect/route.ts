import { after, NextRequest, NextResponse } from 'next/server'
import { dashboardExists, db, newId } from '@/lib/db'
import { capiInsert, flushCapiQueue, type CapiEvent } from '@/lib/capi'
import { findOffer, listOffers, pixelsFor } from '@/lib/offer-config'
import { tickRules } from '@/lib/rules'
import { recordClone } from '@/lib/clones'
import { domainAllowed, landingKey, normalizeVisitorId } from '@/lib/attribution'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

/** Evento do script -> evento da Meta e a coluna do pixel que o habilita. Compra so entra pelo webhook. */
const EVENTS: Record<string, { name: CapiEvent['eventName']; flag: string } | null> = {
  page_view: { name: 'PageView', flag: 'send_page_view' },
  view_content: null,
  initiate_checkout: { name: 'InitiateCheckout', flag: 'send_initiate_checkout' },
  lead: { name: 'Lead', flag: 'send_lead' },
  add_to_cart: { name: 'AddToCart', flag: 'send_add_to_cart' },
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

async function offerOfPage(dashboardId: string, url: string | null): Promise<string | null> {
  const key = landingKey(url)
  if (!key) return null
  const hits = (await listOffers(dashboardId)).filter((o) => o.status === 'active' && landingKey(/^https?:\/\//i.test(o.pageUrl) ? o.pageUrl : `https://${o.pageUrl}`) === key)
  // Duas ofertas na mesma pagina: nao da pra escolher, fica sem oferta.
  return hits.length === 1 ? hits[0].id : null
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-vercel-forwarded-for') || req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || null
  if (tooMany(ip || 'unknown')) return NextResponse.json({ ok: false }, { status: 429, headers: CORS })
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413, headers: CORS })
  let body: any
  try {
    // O tamanho declarado pode mentir: confere o que chegou de fato.
    const raw = await req.text()
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413, headers: CORS })
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false }, { status: 400, headers: CORS })
  }

  const dashboardId = text(body?.dashboardId, 64)
  const type = String(body?.type || '')
  if (!dashboardId || !Object.hasOwn(EVENTS, type)) return NextResponse.json({ ok: false }, { status: 400, headers: CORS })
  if (!(await dashboardExists(dashboardId))) return NextResponse.json({ ok: false }, { status: 404, headers: CORS })

  // Visita na pagina e sinal de anuncio rodando: aproveita para conferir as regras vencidas.
  after(() => tickRules())
  // Script geral (sem data-offer): a pagina cadastrada na oferta diz de qual oferta e a visita.
  const offerId = (await findOffer(dashboardId, text(body.offerId, 64)))?.id
    ?? (await offerOfPage(dashboardId, text(body.url, 2000)))

  const ua = text(req.headers.get('user-agent'))
  const country = req.headers.get('x-vercel-ip-country') || req.headers.get('cf-ipcountry')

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
    return NextResponse.json({ ok: false }, { status: 403, headers: CORS })
  }

  // Um registro por sessao e por clique: um anuncio novo na mesma sessao e outro ponto da jornada.
  const writes: { sql: string; args: any[] }[] = []
  if (type === 'page_view' && visitorId && sessionId) {
    const last: any = (await db.execute({
      sql: `SELECT utm_campaign, utm_content, fbclid, gclid, ttclid, offer_id FROM visits
            WHERE dashboard_id = ? AND visitor_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT 1`,
      args: [dashboardId, visitorId, sessionId],
    })).rows[0]
    const touch = [utms.utm_campaign, utms.utm_content, clicks.fbclid, clicks.gclid, clicks.ttclid, offerId]
    const same = last && touch.join('|') === [last.utm_campaign, last.utm_content, last.fbclid, last.gclid, last.ttclid, last.offer_id].join('|')
    if (!same) writes.push({
      sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, landing_url, referrer,
                                src, sck, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                                fbclid, gclid, ttclid, fbp, fbc, ip, user_agent, country, created_at, offer_id)
            VALUES (?,?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?,?)`,
      args: [
        newId(), dashboardId, visitorId, sessionId, url, text(body.referrer, 2000),
        ...UTM_KEYS.map((k) => utms[k]), ...CLICK_KEYS.map((k) => clicks[k]),
        fbp, fbc, ip, ua, country, now, offerId,
      ],
    })
  }

  writes.push({
    sql: `INSERT INTO events (id, dashboard_id, visitor_id, session_id, type, url, event_id, created_at, offer_id)
          VALUES (?,?,?,?,?,?,?,?,?)`,
    args: [newId(), dashboardId, visitorId, sessionId, type, url, eventId, now, offerId],
  })

  // Espelha no server-side com o mesmo event_id do pixel do navegador.
  const targets = mapped && body.skipCapi !== true ? pixels.filter((p) => p[mapped.flag] && domainAllowed(p.allowed_domain, url)) : []
  for (const p of targets) {
    writes.push(capiInsert(dashboardId, String(p.id), {
      eventName: mapped!.name, eventId, eventTime: Math.floor(Date.now() / 1000), sourceUrl: url,
      ip, userAgent: ua, country, fbp, fbc, visitorId,
    }))
  }
  // Visita, evento e fila numa viagem so ao banco.
  await db.batch(writes, 'write')
  if (targets.length) after(() => flushCapiQueue(20).catch((e) => console.error('CAPI:', e?.message)))

  return NextResponse.json({ ok: true }, { headers: CORS })
}
