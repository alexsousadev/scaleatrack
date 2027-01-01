import { queryOne, run, runBatch } from '../db/query'
import type { Args, Stmt } from '../db/query'

export type LastVisitTouch = { utm_campaign: string | null; utm_content: string | null; fbclid: string | null; gclid: string | null; ttclid: string | null; offer_id: string | null }

export function lastSessionVisit(dashboardId: string, visitorId: string, sessionId: string) {
  return queryOne<LastVisitTouch>(
    `SELECT utm_campaign, utm_content, fbclid, gclid, ttclid, offer_id FROM visits
            WHERE dashboard_id = ? AND visitor_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT 1`,
    [dashboardId, visitorId, sessionId],
  )
}

export function visitInsertStmt(args: Args): Stmt {
  return {
    sql: `INSERT INTO visits (id, dashboard_id, visitor_id, session_id, landing_url, referrer,
                                  src, sck, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                                  fbclid, gclid, ttclid, fbp, fbc, ip, user_agent, country, created_at, offer_id,
                                  city, state, zip, email_hash, phone_hash)
              VALUES (?,?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?)`,
    args,
  }
}

export function visitEnrichStmt(args: Args): Stmt {
  return {
    sql: `UPDATE visits
            SET city = COALESCE(?, city),
                state = COALESCE(?, state),
                zip = COALESCE(?, zip),
                email_hash = COALESCE(?, email_hash),
                phone_hash = COALESCE(?, phone_hash)
            WHERE dashboard_id = ? AND visitor_id = ? AND (session_id = ? OR created_at >= ?)`,
    args,
  }
}

export function eventInsertStmt(args: Args): Stmt {
  return {
    sql: `INSERT INTO events (id, dashboard_id, visitor_id, session_id, type, url, value_cents, currency, event_id, created_at, offer_id)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    args,
  }
}

/** Visita, evento e fila numa viagem so ao banco. */
export const writeTracking = runBatch

export async function insertPageMetric(args: Args) {
  await run(
    `INSERT INTO page_metrics (id, dashboard_id, offer_id, visitor_id, session_id, ad_id, utm_content, path, device, ttfb_ms, lcp_ms, max_scroll, time_ms)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    args,
  )
}
