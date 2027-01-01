import { db } from '../db'
import { invalidateSummaries } from '../summary-cache'
import { linkOrderToOrganic, organicLinkById } from '../repo/organic'

/** Liga a venda a um link rastreado (organico) escolhido a mao. */
export async function linkSaleToOrganic(dashboardId: string, orderId: string, linkId: string): Promise<string | null> {
  const link = await organicLinkById(dashboardId, linkId)
  if (!link) return 'Link não encontrado.'
  const changed = await linkOrderToOrganic(dashboardId, orderId, link)
  invalidateSummaries()
  return changed ? null : 'Venda não encontrada.'
}

/** A venda e os order bumps do mesmo pedido andam juntos. */
const GROUP = `dashboard_id = ? AND (id = ? OR parent_id = ? OR id = (SELECT parent_id FROM orders WHERE id = ?) OR parent_id = (SELECT parent_id FROM orders WHERE id = ?))`
const group = (dashboardId: string, orderId: string) => [dashboardId, orderId, orderId, orderId, orderId]

/** Liga a venda a campanha, conjunto e anuncio escolhidos a mao. Guarda o que havia antes, para desfazer. Devolve o erro, se houver. */
export async function linkSale(dashboardId: string, orderId: string, to: { campaignId: string; adsetId: string | null; adId: string | null }): Promise<string | null> {
  const ids = [to.campaignId, to.adsetId, to.adId].filter(Boolean)
  const rows = (await db.execute({
    sql: `SELECT object_id, level, account_id, campaign_id, adset_id FROM ad_objects WHERE dashboard_id = ? AND object_id IN (SELECT value FROM json_each(?))`,
    args: [dashboardId, JSON.stringify(ids)],
  })).rows
  const find = (id: string | null, level: string) => rows.find((r) => String(r.object_id) === id && r.level === level)
  const campaign = find(to.campaignId, 'campaign'), ad = find(to.adId, 'ad')
  if (!campaign) return 'Escolha uma campanha.'
  if (to.adId && String(ad?.campaign_id) !== to.campaignId) return 'Este anúncio não é da campanha escolhida.'
  // O anuncio ja diz o conjunto dele.
  const adsetId = ad?.adset_id ? String(ad.adset_id) : to.adsetId
  if (!ad && to.adsetId && String(find(to.adsetId, 'adset')?.campaign_id) !== to.campaignId) return 'Este conjunto não é da campanha escolhida.'
  const r = await db.execute({
    sql: `UPDATE orders SET
            manual_link = COALESCE(manual_link, json_object('traffic_source', traffic_source, 'account_id', account_id, 'campaign_id', campaign_id, 'adset_id', adset_id, 'ad_id', ad_id, 'organic_channel', organic_channel, 'organic_link_id', organic_link_id)),
            traffic_source = 'meta', organic_channel = NULL, organic_link_id = NULL, account_id = ?, campaign_id = ?, adset_id = ?, ad_id = ?, updated_at = datetime('now')
          WHERE ${GROUP}`,
    args: [String(campaign.account_id), to.campaignId, adsetId, to.adId, ...group(dashboardId, orderId)],
  })
  invalidateSummaries()
  return r.rowsAffected ? null : 'Venda não encontrada.'
}

export async function unlinkSale(dashboardId: string, orderId: string): Promise<string | null> {
  const was = (k: string) => `${k} = json_extract(manual_link, '$.${k}')`
  const r = await db.execute({
    sql: `UPDATE orders SET ${['traffic_source', 'account_id', 'campaign_id', 'adset_id', 'ad_id', 'organic_channel', 'organic_link_id'].map(was).join(', ')}, manual_link = NULL, updated_at = datetime('now')
          WHERE manual_link IS NOT NULL AND ${GROUP}`,
    args: group(dashboardId, orderId),
  })
  invalidateSummaries()
  return r.rowsAffected ? null : 'Esta venda não tem vínculo feito à mão.'
}
