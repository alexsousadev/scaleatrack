import { queryOne, queryRows, run, runBatch } from '../db/query'
import type { Args } from '../db/query'

export type OfferPixelRow = { offer_id: string; platform_pixel_id: string; test_code: string | null; token_raw: string | null }
export type OfferProductRow = { name: string; sales: number; bump: number }
export type AdLandingRow = { campaign_id: string; landing: string; ads: number; active: number }
export type ConnectedHookRow = { platform: string; name: string }
export type PixelWithTargetRow = { id: string; target: string; platform_pixel_id: string; capi_token: string | null }

export function pixelsByOffer(dashboardId: string) {
  return queryRows<OfferPixelRow>(
    `SELECT p.offer_id, t.platform_pixel_id, t.test_code,
                   t.capi_token AS token_raw
            FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.dashboard_id = ? AND p.offer_id IS NOT NULL`,
    [dashboardId],
  )
}

export function visitTotalsByOffer(dashboardId: string) {
  return queryRows<{ offer_id: string; total: number }>(`SELECT offer_id, COUNT(*) AS total FROM visits WHERE dashboard_id = ? AND offer_id IS NOT NULL GROUP BY offer_id`, [dashboardId])
}

export function soldProducts(dashboardId: string) {
  return queryRows<OfferProductRow>(
    `SELECT i.product_name AS name, COUNT(DISTINCT i.order_id) AS sales, AVG(i.is_bump) >= 0.5 AS bump FROM order_items i
            WHERE i.dashboard_id = ? GROUP BY i.product_name ORDER BY bump, sales DESC`,
    [dashboardId],
  )
}

export function connectedHooks(dashboardId: string) {
  return queryRows<ConnectedHookRow>(`SELECT platform, name FROM api_tokens WHERE dashboard_id = ? UNION SELECT platform, name FROM webhooks WHERE dashboard_id = ?`, [dashboardId, dashboardId])
}

export function adLandings(dashboardId: string) {
  return queryRows<AdLandingRow>(
    `SELECT campaign_id, landing, COUNT(*) AS ads, SUM(effective_status = 'ACTIVE') AS active FROM ad_objects
            WHERE dashboard_id = ? AND level = 'ad' AND campaign_id IS NOT NULL AND landing <> '' GROUP BY campaign_id, landing`,
    [dashboardId],
  )
}

export async function trackingDomain(dashboardId: string) {
  const r = await queryOne<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [`tracking_domain:${dashboardId}`])
  return String(r?.value || '')
}

export async function insertOffer(id: string, dashboardId: string, name: string, products: string[], pageUrl: string | null) {
  await run(`INSERT INTO offers (id, dashboard_id, name, products, page_url) VALUES (?,?,?,?,?)`, [id, dashboardId, name, JSON.stringify(products), pageUrl])
}

export async function setOfferProducts(updates: { id: string; products: string[] }[]) {
  await runBatch(updates.map((o) => ({ sql: `UPDATE offers SET products = ? WHERE id = ?`, args: [JSON.stringify(o.products), o.id] })))
}

/** Quem ja tinha outras juntas leva todas para a nova principal. */
export async function mergeOffers(offerId: string, dashboardId: string, mergeIds: string[]) {
  await run(
    `UPDATE offers SET merged_into = ? WHERE dashboard_id = ? AND id <> ? AND (id IN (SELECT value FROM json_each(?)) OR merged_into IN (SELECT value FROM json_each(?)))`,
    [offerId, dashboardId, offerId, JSON.stringify(mergeIds), JSON.stringify(mergeIds)],
  )
}

export async function splitOffer(dashboardId: string, splitId: string, offerId: string) {
  await run(`UPDATE offers SET merged_into = NULL WHERE dashboard_id = ? AND id = ? AND merged_into = ?`, [dashboardId, splitId, offerId])
}

export async function updateOfferColumns(offerId: string, set: Record<string, string | null>) {
  const columns = Object.keys(set)
  if (!columns.length) return
  await run(`UPDATE offers SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...(Object.values(set) as Args), offerId])
}

export function offerPixel(offerId: string) {
  return queryOne<PixelWithTargetRow>(
    `SELECT p.id, t.id AS target, t.platform_pixel_id, t.capi_token FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.offer_id = ?`,
    [offerId],
  )
}

export async function updatePixelTarget(targetId: string, platformPixelId: string, testCode: string | null, sealedToken: string | null) {
  await run(`UPDATE pixel_targets SET platform_pixel_id = ?, test_code = ?, capi_token = COALESCE(?, capi_token) WHERE id = ?`, [platformPixelId, testCode, sealedToken, targetId])
}

export async function insertOfferPixel(p: { id: string; targetId: string; dashboardId: string; offerId: string; offerName: string; platformPixelId: string; sealedToken: string | null; testCode: string | null }) {
  await runBatch([
    { sql: `INSERT INTO pixels (id, dashboard_id, offer_id, name, send_initiate_checkout, ic_detection_type, ic_detection_value) VALUES (?,?,?,?,1,'button_url_match','checkout')`, args: [p.id, p.dashboardId, p.offerId, p.offerName] },
    { sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token, test_code) VALUES (?,?,?,?,?,?)`, args: [p.targetId, p.id, p.platformPixelId, p.offerName, p.sealedToken, p.testCode] },
  ])
}

export async function removeOfferPixel(offerId: string) {
  const own = `SELECT id FROM pixels WHERE offer_id = ?`
  await runBatch([
    { sql: `DELETE FROM pixel_targets WHERE pixel_id IN (${own})`, args: [offerId] },
    { sql: `DELETE FROM capi_queue WHERE status != 'sent' AND pixel_id IN (${own})`, args: [offerId] },
    { sql: `DELETE FROM pixels WHERE offer_id = ?`, args: [offerId] },
  ])
}

export async function deleteOffer(offerId: string) {
  await run(`DELETE FROM offer_links WHERE offer_id = ?`, [offerId])
  await run(`UPDATE offers SET merged_into = NULL WHERE merged_into = ?`, [offerId])
  await run(`DELETE FROM offers WHERE id = ?`, [offerId])
}
