import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { findOffer, offerIds } from '@/lib/offer-config'
import { getOffers } from '@/lib/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Resultado da oferta no periodo e o que foi enviado para a Meta. */
export async function GET(req: NextRequest) {
  try {
    const { dashboardId, range, currency } = await readContext(req)
    const offer = await findOffer(dashboardId, req.nextUrl.searchParams.get('id'))
    if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
    const period = [dashboardId, JSON.stringify(offerIds(offer)), range.fromUtc, range.toUtc]
    const queue = `FROM capi_queue WHERE pixel_id IN (SELECT id FROM pixels WHERE offer_id IN (SELECT value FROM json_each(?))) AND created_at BETWEEN datetime(?) AND datetime(?)`
    const [all, visits, checkouts, events, errors] = await Promise.all([
      getOffers(dashboardId, range),
      db.execute({ sql: `SELECT COUNT(DISTINCT visitor_id) AS c FROM visits WHERE dashboard_id = ? AND offer_id IN (SELECT value FROM json_each(?)) AND created_at BETWEEN ? AND ?`, args: period }),
      db.execute({ sql: `SELECT COUNT(DISTINCT visitor_id) AS c FROM events WHERE dashboard_id = ? AND offer_id IN (SELECT value FROM json_each(?)) AND created_at BETWEEN ? AND ? AND type = 'initiate_checkout'`, args: period }),
      db.execute({
        sql: `SELECT event_name, SUM(status = 'sent') AS sent, SUM(status IN ('pending','sending')) AS pending, SUM(status = 'failed') AS failed, MAX(sent_at) AS last ${queue} GROUP BY event_name`,
        args: period.slice(1),
      }),
      db.execute({ sql: `SELECT last_error AS error, COUNT(*) AS total ${queue} AND last_error IS NOT NULL GROUP BY last_error ORDER BY total DESC LIMIT 5`, args: period.slice(1) }),
    ])
    const row = [...all.positive, ...all.negative].find((o) => o.id === offer.id)
    return NextResponse.json({
      currency,
      result: row ?? { revenue: 0, spend: 0, profit: 0, sales: 0, roas: null, campaigns: 0 },
      visitors: Number((visits.rows[0] as any).c), checkouts: Number((checkouts.rows[0] as any).c),
      events: events.rows, errors: errors.rows,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
