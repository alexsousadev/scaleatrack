import { queryRows } from '../db/query'

export type FirstAdRow = { parent: string; object_id: string; total: number }

/** Primeiro anuncio de cada campanha ou conjunto (ativos primeiro). `column` vem de uma lista fixa do chamador. */
export function firstAdPerParent(dashboardId: string, column: 'campaign_id' | 'adset_id', parents: string[]) {
  return queryRows<FirstAdRow>(
    `SELECT parent, object_id, total FROM (
              SELECT ${column} AS parent, object_id, COUNT(*) OVER (PARTITION BY ${column}) AS total,
                     ROW_NUMBER() OVER (PARTITION BY ${column} ORDER BY effective_status = 'ACTIVE' DESC, name) AS position
              FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level = 'ad' AND ${column} IN (SELECT value FROM json_each(?))
            ) WHERE position = 1`,
    [dashboardId, JSON.stringify(parents)],
  )
}

export type AdTokenRow = { object_id: string; account_id: string; access_token: string | null }

export function adsMissingMedia(dashboardId: string, adIds: string[]) {
  return queryRows<AdTokenRow>(
    `SELECT o.object_id, o.account_id, a.access_token FROM ad_objects o
          JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.platform = o.platform AND a.account_id = o.account_id
          WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'ad' AND o.object_id IN (SELECT value FROM json_each(?))
            AND NOT EXISTS (SELECT 1 FROM ad_media m WHERE m.dashboard_id = o.dashboard_id AND m.ad_id = o.object_id
              AND m.expires_at > unixepoch() + 3600 AND (o.creative_id IS NULL OR m.creative_id IS NULL OR m.creative_id = o.creative_id))`,
    [dashboardId, JSON.stringify(adIds)],
  )
}

export type AdMediaRow = { ad_id: string; kind: string | null; media_key: string | null; image: string | null; title: string | null; body: string | null }

export function adMediaFor(dashboardId: string, adIds: string[]) {
  return queryRows<AdMediaRow>(`SELECT ad_id, kind, media_key, image, title, body FROM ad_media WHERE dashboard_id = ? AND ad_id IN (SELECT value FROM json_each(?))`, [dashboardId, JSON.stringify(adIds)])
}

export type AdLineageRow = { object_id: string; adset_id: string | null; campaign_id: string | null; account_id: string; access_token: string | null }

export function adLineageWithToken(dashboardId: string, adIds: string[]) {
  return queryRows<AdLineageRow>(
    `SELECT o.object_id, o.adset_id, o.campaign_id, o.account_id, a.access_token FROM ad_objects o
            JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.platform = o.platform AND a.account_id = o.account_id
            WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'ad' AND o.object_id IN (SELECT value FROM json_each(?))`,
    [dashboardId, JSON.stringify(adIds)],
  )
}

export type PreviewAdRow = { object_id: string; name: string | null; account_id: string; access_token: string | null }

export function previewAds(dashboardId: string, column: 'object_id' | 'adset_id' | 'campaign_id', id: string) {
  return queryRows<PreviewAdRow>(
    `SELECT o.object_id, o.name, o.account_id, a.access_token FROM ad_objects o
          JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.platform = o.platform AND a.account_id = o.account_id
          WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'ad' AND o.${column} = ?
          ORDER BY o.effective_status = 'ACTIVE' DESC, o.name LIMIT 100`,
    [dashboardId, id],
  )
}
