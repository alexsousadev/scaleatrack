import { after, NextRequest, NextResponse } from 'next/server'
import { dashboardExists, db, newId } from '@/lib/db'
import { enqueueCapi, flushCapiQueue, type CapiEvent } from '@/lib/capi'
import { findOffer, pixelsFor } from '@/lib/offer-config'
import { tickRules } from '@/lib/rules'
import { domainAllowed, normalizeVisitorId } from '@/lib/attribution'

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

const text = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false }, { status: 400, headers: CORS })
  }

  const dashboardId = text(body?.dashboardId, 64)
  const type = String(body?.type || '')
  if (!dashboardId || !Object.hasOwn(EVENTS, type)) return NextResponse.json({ ok: false }, { status: 400, headers: CORS })
  if (!(await dashboardExists(dashboardId))) return NextResponse.json({ ok: false }, { status: 404, headers: CORS })

  // Visita na pagina e sinal de anuncio rodando: aproveita para conferir as regras vencidas.
  after(() => tickRules())
  const offerId = (await findOffer(dashboardId, text(body.offerId, 64)))?.id ?? null

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || null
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

  // Um registro por sessao e por clique: um anuncio novo na mesma sessao e outro ponto da jornada.
  if (type === 'page_view' && visitorId && sessionId) {
    const last: any = (await db.execute({
      sql: `SELECT utm_campaign, utm_content, fbclid, gclid, ttclid, offer_id FROM visits
            WHERE dashboard_id = ? AND visitor_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT 1`,
      args: [dashboardId, visitorId, sessionId],
    })).rows[0]
    const touch = [utms.utm_campaign, utms.utm_content, clicks.fbclid, clicks.gclid, clicks.ttclid, offerId]
    const same = last && touch.join('|') === [last.utm_campaign, last.utm_content, last.fbclid, last.gclid, last.ttclid, last.offer_id].join('|')
    if (!same) {
      await db.execute({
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
  }

  await db.execute({
    sql: `INSERT INTO events (id, dashboard_id, visitor_id, session_id, type, url, event_id, created_at, offer_id)
          VALUES (?,?,?,?,?,?,?,?,?)`,
    args: [newId(), dashboardId, visitorId, sessionId, type, url, eventId, now, offerId],
  })

  // Espelha no server-side com o mesmo event_id do pixel do navegador.
  const mapped = EVENTS[type]
  if (mapped && body.skipCapi !== true) {
    const targets = (await pixelsFor(dashboardId, offerId)).filter((p) => p[mapped.flag] && domainAllowed(p.allowed_domain, url))
    for (const p of targets) {
      await enqueueCapi(dashboardId, String(p.id), {
        eventName: mapped.name, eventId, eventTime: Math.floor(Date.now() / 1000), sourceUrl: url,
        ip, userAgent: ua, country, fbp, fbc, visitorId,
      })
    }
    if (targets.length) after(() => flushCapiQueue(20).catch((e) => console.error('CAPI:', e?.message)))
  }

  return NextResponse.json({ ok: true }, { headers: CORS })
}
