import { queryOne, queryRows, run, runBatch } from '../db/query'
import type { Args } from '../db/query'
import { invalidateOffers } from '../offers/offers-cache'

/** Invalida o cache de ofertas depois da escrita (e antes, para quem ler no meio nao fixar o valor velho). */
async function mutating<T>(dashboardId: string | undefined, fn: () => Promise<T>): Promise<T> {
  invalidateOffers(dashboardId)
  try { return await fn() } finally { invalidateOffers(dashboardId) }
}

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

export async function insertOffer(id: string, dashboardId: string, name: string, products: string[], pageUrl: string | null, trafficMode = 'paid') {
  return mutating(dashboardId, async () => {
    await run(`INSERT INTO offers (id, dashboard_id, name, products, page_url, traffic_mode) VALUES (?,?,?,?,?,?)`, [id, dashboardId, name, JSON.stringify(products), pageUrl, trafficMode])
  })
}

export async function setOfferProducts(updates: { id: string; products: string[] }[]) {
  return mutating(undefined, async () => {
    await runBatch(updates.map((o) => ({ sql: `UPDATE offers SET products = ? WHERE id = ?`, args: [JSON.stringify(o.products), o.id] })))
  })
}

/** Quem ja tinha outras juntas leva todas para a nova principal. */
export async function mergeOffers(offerId: string, dashboardId: string, mergeIds: string[]) {
  return mutating(dashboardId, async () => {
    await run(
      `UPDATE offers SET merged_into = ? WHERE dashboard_id = ? AND id <> ? AND (id IN (SELECT value FROM json_each(?)) OR merged_into IN (SELECT value FROM json_each(?)))`,
      [offerId, dashboardId, offerId, JSON.stringify(mergeIds), JSON.stringify(mergeIds)],
    )
  })
}

export async function splitOffer(dashboardId: string, splitId: string, offerId: string) {
  return mutating(dashboardId, async () => {
    await run(`UPDATE offers SET merged_into = NULL WHERE dashboard_id = ? AND id = ? AND merged_into = ?`, [dashboardId, splitId, offerId])
  })
}

export async function updateOfferColumns(offerId: string, set: Record<string, string | null>) {
  const columns = Object.keys(set)
  if (!columns.length) return
  return mutating(undefined, async () => {
    await run(`UPDATE offers SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...(Object.values(set) as Args), offerId])
  })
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
  return mutating(undefined, async () => {
    await run(`DELETE FROM offer_links WHERE offer_id = ?`, [offerId])
    await run(`UPDATE offers SET merged_into = NULL WHERE merged_into = ?`, [offerId])
    await run(`DELETE FROM offers WHERE id = ?`, [offerId])
  })
}

export async function orderProductNames(dashboardId: string) {
  return queryRows<{ name: string }>(`SELECT DISTINCT product_name AS name FROM order_items WHERE dashboard_id = ? AND product_name <> ''`, [dashboardId])
}

export type OfferRefRecord = { id: string; kind: string; url: string | null; body: string; tags: string; created_at: string }

export function listOfferRefs(dashboardId: string, offerId: string) {
  return queryRows<OfferRefRecord>(`SELECT * FROM offer_refs WHERE dashboard_id = ? AND offer_id = ? ORDER BY created_at DESC`, [dashboardId, offerId])
}

export async function countOfferRefs(dashboardId: string, offerId: string) {
  return Number((await queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM offer_refs WHERE dashboard_id = ? AND offer_id = ?`, [dashboardId, offerId]))?.c)
}

type RefFields = { kind: string; url: string | null; body: string; tags: string[] }

export async function insertOfferRef(id: string, dashboardId: string, offerId: string, c: RefFields) {
  await run(`INSERT INTO offer_refs (id, dashboard_id, offer_id, kind, url, body, tags, created_at) VALUES (?,?,?,?,?,?,?,?)`, [id, dashboardId, offerId, c.kind, c.url, c.body, JSON.stringify(c.tags), new Date().toISOString()])
}

export async function updateOfferRef(id: string, dashboardId: string, c: RefFields) {
  const r = await run(`UPDATE offer_refs SET kind = ?, url = ?, body = ?, tags = ? WHERE id = ? AND dashboard_id = ?`, [c.kind, c.url, c.body, JSON.stringify(c.tags), id, dashboardId])
  return r.rowsAffected
}

export async function deleteOfferRef(id: string, dashboardId: string) {
  await run(`DELETE FROM offer_refs WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
}

export type CampaignChildRow = { id: string; level: string; name: string | null; adset_id: string | null; status: string | null }

export function campaignChildren(dashboardId: string, campaignId: string) {
  return queryRows<CampaignChildRow>(
    `SELECT object_id AS id, level, name, adset_id, effective_status AS status FROM ad_objects
            WHERE dashboard_id = ? AND campaign_id = ? AND level IN ('adset', 'ad') ORDER BY effective_status = 'ACTIVE' DESC, name`,
    [dashboardId, campaignId],
  )
}

export function linkableAccounts(dashboardId: string) {
  return queryRows<{ id: string; name: string | null; enabled: number }>(`SELECT account_id AS id, name, enabled FROM ad_accounts WHERE dashboard_id = ? ORDER BY enabled DESC, name`, [dashboardId])
}

export function linkableCampaigns(dashboardId: string) {
  return queryRows<{ id: string; name: string | null; account_id: string; status: string | null }>(
    `SELECT object_id AS id, name, account_id, effective_status AS status FROM ad_objects WHERE dashboard_id = ? AND level = 'campaign' ORDER BY effective_status = 'ACTIVE' DESC, object_id DESC`,
    [dashboardId],
  )
}

export function offerLinks(dashboardId: string) {
  return queryRows<{ object_id: string; offer_id: string }>(`SELECT object_id, offer_id FROM offer_links WHERE dashboard_id = ?`, [dashboardId])
}

export async function applyOfferLinks(dashboardId: string, ids: string[], level: string, offerId: string, on: unknown, unlinkIds: string[]) {
  await runBatch(ids.map((id) => on
    ? { sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) VALUES (?,?,?,?) ON CONFLICT (dashboard_id, object_id) DO UPDATE SET offer_id = excluded.offer_id, level = excluded.level`, args: [dashboardId, id, level, offerId] }
    : { sql: `DELETE FROM offer_links WHERE dashboard_id = ? AND object_id = ? AND offer_id IN (SELECT value FROM json_each(?))`, args: [dashboardId, id, JSON.stringify(unlinkIds)] }))
}

export type UnlinkedSpendRow = { id: string; spend: number; name: string | null; status: string | null; account: string | null }

export function campaignSpendWithNames(dashboardId: string, fromLocal: string, toLocal: string) {
  return queryRows<UnlinkedSpendRow>(
    `SELECT i.campaign_id AS id, SUM(i.spend_cents) AS spend,
                   (SELECT name FROM ad_objects o WHERE o.dashboard_id = i.dashboard_id AND o.object_id = i.campaign_id LIMIT 1) AS name,
                   (SELECT effective_status FROM ad_objects o WHERE o.dashboard_id = i.dashboard_id AND o.object_id = i.campaign_id LIMIT 1) AS status,
                   (SELECT name FROM ad_accounts a WHERE a.dashboard_id = i.dashboard_id AND a.account_id = i.account_id LIMIT 1) AS account
            FROM ad_insights i WHERE i.dashboard_id = ? AND i.date BETWEEN ? AND ? AND i.campaign_id IS NOT NULL
            GROUP BY i.campaign_id HAVING SUM(i.spend_cents) > 0 ORDER BY spend DESC`,
    [dashboardId, fromLocal, toLocal],
  )
}

export type OfferEconomics = { fee_percent: number | null; tax_percent: number | null; unit_cost_cents: number | null }

export function offerEconomics(offerId: string) {
  return queryOne<OfferEconomics>(`SELECT fee_percent, tax_percent, unit_cost_cents FROM offers WHERE id = ?`, [offerId])
}

export type OfferSalesTotals = { paid: number | null; paid_all: number | null; gross: number | null; net: number | null; refunded: number | null }

export function offerSalesTotals(dashboardId: string, fromUtc: string, toUtc: string, orderIds: string[]) {
  return queryOne<OfferSalesTotals>(
    `SELECT SUM(status = 'paid' AND parent_id IS NULL) AS paid, SUM(status = 'paid') AS paid_all, SUM(CASE WHEN status = 'paid' THEN gross_cents ELSE 0 END) AS gross,
                   SUM(CASE WHEN status = 'paid' THEN net_cents ELSE 0 END) AS net,
                   SUM(status IN ('refunded', 'chargedback') AND parent_id IS NULL) AS refunded
            FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND id IN (SELECT value FROM json_each(?))`,
    [dashboardId, fromUtc, toUtc, JSON.stringify(orderIds)],
  )
}

export async function campaignSpendTotal(dashboardId: string, fromLocal: string, toLocal: string, campaignIds: string[]) {
  const r = await queryOne<{ spend: number }>(
    `SELECT COALESCE(SUM(spend_cents), 0) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ? AND campaign_id IN (SELECT value FROM json_each(?))`,
    [dashboardId, fromLocal, toLocal, JSON.stringify(campaignIds)],
  )
  return Number(r?.spend || 0)
}

export async function setOfferEconomics(offerId: string, fee: number | null, tax: number | null, cost: number | null) {
  await run(`UPDATE offers SET fee_percent = ?, tax_percent = ?, unit_cost_cents = ? WHERE id = ?`, [fee, tax, cost, offerId])
}
