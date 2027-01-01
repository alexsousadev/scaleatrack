import { queryOne, queryRows, run } from '../db/query'

export type OrganicLinkRow = {
  id: string; dashboard_id: string; offer_id: string; channel: string; placement: string; campaign: string; slug: string
  target_url: string; clicks: number; archived: number; created_at: string
}
export type OrganicLinkStats = OrganicLinkRow & { visits: number; checkouts: number; sales: number; revenue: number }

export async function insertOrganicLink(l: Omit<OrganicLinkRow, 'clicks' | 'archived' | 'created_at'>) {
  await run(
    `INSERT INTO organic_links (id, dashboard_id, offer_id, channel, placement, campaign, slug, target_url) VALUES (?,?,?,?,?,?,?,?)`,
    [l.id, l.dashboard_id, l.offer_id, l.channel, l.placement, l.campaign, l.slug, l.target_url],
  )
}

export const organicLinkBySlug = (slug: string) => queryOne<OrganicLinkRow>(`SELECT * FROM organic_links WHERE slug = ?`, [slug])

export const organicLinkById = (dashboardId: string, id: string) =>
  queryOne<OrganicLinkRow>(`SELECT * FROM organic_links WHERE dashboard_id = ? AND id = ?`, [dashboardId, id])

/** Conta o clique e devolve o destino salvo, numa viagem so. Slug que nao existe devolve undefined. */
export const countOrganicClick = (slug: string) =>
  queryOne<{ target_url: string }>(`UPDATE organic_links SET clicks = clicks + 1 WHERE slug = ? RETURNING target_url`, [slug])

export async function setOrganicArchived(dashboardId: string, id: string, archived: boolean) {
  return (await run(`UPDATE organic_links SET archived = ? WHERE dashboard_id = ? AND id = ?`, [archived ? 1 : 0, dashboardId, id])).rowsAffected
}

/** Quantos links ativos cada oferta tem (usado nas etapas da Configuracao). */
export const organicLinkCounts = (dashboardId: string) =>
  queryRows<{ offer_id: string; total: number }>(`SELECT offer_id, COUNT(*) AS total FROM organic_links WHERE dashboard_id = ? AND archived = 0 GROUP BY offer_id`, [dashboardId])

const LINK_OF_ORDER = `COALESCE(o.organic_link_id, (SELECT p.organic_link_id FROM orders p WHERE p.id = o.parent_id))`

/** Links da oferta com o que cada um trouxe no periodo. Visita e checkout casam pelo slug no utm_content. */
export function organicLinkStats(dashboardId: string, offerIds: string[], fromUtc: string, toUtc: string, withArchived = false) {
  return queryRows<OrganicLinkStats>(
    `SELECT l.*,
       (SELECT COUNT(DISTINCT v.visitor_id) FROM visits v WHERE v.dashboard_id = l.dashboard_id AND v.utm_content = l.slug AND v.created_at BETWEEN ? AND ?) AS visits,
       (SELECT COUNT(DISTINCT e.visitor_id) FROM events e WHERE e.dashboard_id = l.dashboard_id AND e.type = 'initiate_checkout' AND e.created_at BETWEEN ? AND ?
          AND e.visitor_id IN (SELECT v.visitor_id FROM visits v WHERE v.dashboard_id = l.dashboard_id AND v.utm_content = l.slug)) AS checkouts,
       (SELECT COUNT(*) FROM orders o WHERE o.dashboard_id = l.dashboard_id AND o.status = 'paid' AND o.parent_id IS NULL AND ${LINK_OF_ORDER} = l.id AND o.created_at BETWEEN ? AND ?) AS sales,
       (SELECT COALESCE(SUM(o.net_cents), 0) FROM orders o WHERE o.dashboard_id = l.dashboard_id AND o.status = 'paid' AND ${LINK_OF_ORDER} = l.id AND o.created_at BETWEEN ? AND ?) AS revenue
     FROM organic_links l
     WHERE l.dashboard_id = ? AND l.offer_id IN (SELECT value FROM json_each(?))${withArchived ? '' : ' AND l.archived = 0'}
     ORDER BY l.created_at DESC`,
    [fromUtc, toUtc, fromUtc, toUtc, fromUtc, toUtc, fromUtc, toUtc, dashboardId, JSON.stringify(offerIds)],
  )
}

/** Links para escolher ao vincular uma venda a mao. */
export const organicLinksOf = (dashboardId: string, includeArchived = false) =>
  queryRows<OrganicLinkRow & { offer_name: string | null }>(
    `SELECT l.*, (SELECT name FROM offers WHERE id = l.offer_id) AS offer_name FROM organic_links l
     WHERE l.dashboard_id = ?${includeArchived ? '' : ' AND l.archived = 0'} ORDER BY l.created_at DESC LIMIT 200`,
    [dashboardId],
  )

/** Atribui a venda (e seus order bumps) a um link organico. Guarda o que havia, para desfazer. */
export async function linkOrderToOrganic(dashboardId: string, orderId: string, link: OrganicLinkRow) {
  const r = await run(
    `UPDATE orders SET
       manual_link = COALESCE(manual_link, json_object('traffic_source', traffic_source, 'account_id', account_id, 'campaign_id', campaign_id, 'adset_id', adset_id, 'ad_id', ad_id, 'organic_channel', organic_channel, 'organic_link_id', organic_link_id)),
       traffic_source = 'organic', organic_channel = ?, organic_link_id = ?, account_id = NULL, campaign_id = NULL, adset_id = NULL, ad_id = NULL, updated_at = datetime('now')
     WHERE dashboard_id = ? AND (id = ? OR parent_id = ? OR id = (SELECT parent_id FROM orders WHERE id = ?) OR parent_id = (SELECT parent_id FROM orders WHERE id = ?))`,
    [link.channel, link.id, dashboardId, orderId, orderId, orderId, orderId],
  )
  return r.rowsAffected
}
