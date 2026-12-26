import { db } from '../db'
import type { DbRow } from '../db/query'
import type { Range } from '../metrics'
import { offerIds, type Offer } from './offer-config'
import { getOffers } from './offers'
import { bumpStats, pageTest } from './offer-insights'

/** Resultado da oferta no periodo e o que foi enviado para a Meta. Usado pela tela da oferta e pelo MCP. */
export async function offerDetail(dashboardId: string, offer: Offer, range: Range) {
  const period = [dashboardId, JSON.stringify(offerIds(offer)), range.fromUtc, range.toUtc]
  const queue = `FROM capi_queue WHERE pixel_id IN (SELECT id FROM pixels WHERE offer_id IN (SELECT value FROM json_each(?))) AND created_at BETWEEN datetime(?) AND datetime(?)`
  const [all, visits, checkouts, events, errors, pages, bumps] = await Promise.all([
    getOffers(dashboardId, range),
    db.execute({ sql: `SELECT COUNT(DISTINCT visitor_id) AS c FROM visits WHERE dashboard_id = ? AND offer_id IN (SELECT value FROM json_each(?)) AND created_at BETWEEN ? AND ?`, args: period }),
    db.execute({ sql: `SELECT COUNT(DISTINCT visitor_id) AS c FROM events WHERE dashboard_id = ? AND offer_id IN (SELECT value FROM json_each(?)) AND created_at BETWEEN ? AND ? AND type = 'initiate_checkout'`, args: period }),
    db.execute({
      sql: `SELECT event_name, SUM(status = 'sent') AS sent, SUM(status IN ('pending','sending')) AS pending, SUM(status = 'failed') AS failed, MAX(sent_at) AS last ${queue} GROUP BY event_name`,
      args: period.slice(1),
    }),
    db.execute({ sql: `SELECT last_error AS error, COUNT(*) AS total ${queue} AND last_error IS NOT NULL GROUP BY last_error ORDER BY total DESC LIMIT 5`, args: period.slice(1) }),
    pageTest(dashboardId, offer, range),
    bumpStats(dashboardId, offer, range),
  ])
  const row = [...all.positive, ...all.negative].find((o) => o.id === offer.id)
  return {
    result: row ?? { revenue: 0, spend: 0, profit: 0, sales: 0, pending: 0, refused: 0, refusedRevenue: 0, roas: null, campaigns: 0 },
    visitors: Number((visits.rows[0] as DbRow).c), checkouts: Number((checkouts.rows[0] as DbRow).c),
    events: events.rows, errors: errors.rows, pages, bumps,
  }
}
