import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { findOffer, offerOfPage, pixelsFor } from '@/lib/offers/offer-config'
import { corsHeaders } from '@/lib/tracking/first-party'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const configCors = (req: NextRequest) =>
  corsHeaders(req.headers.get('origin'), req.headers.get('x-forwarded-host') || req.headers.get('host'), {
    methods: 'GET, OPTIONS',
    cacheControl: 'public, max-age=300',
  }).headers

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: configCors(req) })
}

/** Config publica que o t.js usa pra detectar cliques e disparar o pixel. Nunca inclui tokens. */
export async function GET(req: NextRequest) {
  const headers = configCors(req)
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ pixels: [] }, { headers })

  await initDb()
  // Instalacoes antigas usam o id do pixel no lugar do id da operacao.
  const single: any = (await db.execute({ sql: `SELECT dashboard_id FROM pixels WHERE id = ?`, args: [id] })).rows[0]
  const dashboardId = single ? String(single.dashboard_id) : id
  const offer = (await findOffer(dashboardId, req.nextUrl.searchParams.get('offer')))
    ?? (await offerOfPage(dashboardId, req.nextUrl.searchParams.get('url')))
  const all = await pixelsFor(dashboardId, offer?.id ?? null)
  const rows = single ? all.filter((p) => p.id === id) : all

  return NextResponse.json(
    {
      dashboardId: single ? dashboardId : null,
      offerId: offer?.id ?? null,
      offerName: offer?.name ?? null,
      pixels: rows.map((p) => ({
        metaIds: String(p.meta_ids || '').split(',').filter((v) => /^\d+$/.test(v)),
        browser: !!p.browser_pixel,
        allowedDomain: p.allowed_domain || null,
        initiateCheckout: !p.send_initiate_checkout ? null : offer?.checkoutLinks.length ? { type: 'checkout_links', value: offer.checkoutLinks } : { type: p.ic_detection_type, value: p.ic_detection_value },
        lead: p.send_lead ? { type: 'button_text_match', value: p.lead_detection_value } : null,
        addToCart: p.send_add_to_cart ? { type: p.atc_detection_type, value: p.atc_detection_value } : null,
      })),
    },
    { headers }
  )
}
