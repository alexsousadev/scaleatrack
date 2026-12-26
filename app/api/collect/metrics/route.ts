import { NextRequest, NextResponse } from 'next/server'
import { dashboardExists, db, newId } from '@/lib/db'
import { findOffer, offerOfPage, pixelsFor } from '@/lib/offers/offer-config'
import { domainAllowed, normalizeVisitorId } from '@/lib/tracking/attribution'
import { splitNameId } from '@/lib/tracking/utm'
import { corsHeaders } from '@/lib/tracking/first-party'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const metricsCors = (req: NextRequest) =>
  corsHeaders(req.headers.get('origin'), req.headers.get('x-forwarded-host') || req.headers.get('host'), {
    methods: 'POST, OPTIONS',
    allowHeaders: 'Content-Type',
  })
const MAX_BYTES = 2048
const PER_MINUTE = 60
const hits = new Map<string, { count: number; reset: number }>()
function tooMany(ip: string, now = Date.now()) {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
  const h = hits.get(ip)
  if (!h || h.reset <= now) { hits.set(ip, { count: 1, reset: now + 60e3 }); return false }
  return ++h.count > PER_MINUTE
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const clamp = (v: unknown, max: number) => {
  const n = Number(v)
  return v == null || v === '' || !Number.isFinite(n) || n < 0 ? null : Math.min(Math.round(n), max)
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: metricsCors(req).headers })
}

export async function POST(req: NextRequest) {
  const headers = metricsCors(req).headers
  const ip = req.headers.get('x-vercel-forwarded-for') || req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  if (tooMany(ip)) return NextResponse.json({ ok: false }, { status: 429, headers })
  let body: any
  try {
    const raw = await req.text()
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413, headers })
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false }, { status: 400, headers })
  }
  const dashboardId = text(body?.dashboardId, 64)
  if (!dashboardId || !(await dashboardExists(dashboardId))) return NextResponse.json({ ok: false }, { status: 404, headers })

  const ua = req.headers.get('user-agent') || ''
  const device = /mobi|android|iphone|ipad/i.test(ua) ? 'mobile' : 'desktop'
  const utm = text(body.utmContent, 300)
  const url = text(body.url, 2000)
  let path: string | null = null
  try { if (url) path = text(new URL(url).pathname, 300) } catch {}
  const offerId = (await findOffer(dashboardId, text(body.offerId, 64)))?.id ?? (await offerOfPage(dashboardId, url))?.id ?? null
  const pixels = await pixelsFor(dashboardId, offerId)
  if (pixels.length && pixels.every((p) => String(p.allowed_domain ?? '').trim()) && !pixels.some((p) => domainAllowed(p.allowed_domain, url))) {
    return NextResponse.json({ ok: false }, { status: 403, headers })
  }

  await db.execute({
    sql: `INSERT INTO page_metrics (id, dashboard_id, offer_id, visitor_id, session_id, ad_id, utm_content, path, device, ttfb_ms, lcp_ms, max_scroll, time_ms)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [
      newId(), dashboardId, offerId, normalizeVisitorId(body.visitorId), text(body.sessionId, 64), splitNameId(utm).id, utm, path, device,
      clamp(body.ttfb, 60000), clamp(body.lcp, 120000), clamp(body.scroll, 100), clamp(body.time, 3600000),
    ],
  })
  return NextResponse.json({ ok: true }, { headers })
}
