import { db } from '../db'
import type { MetaInsight } from './types'
import { GRAPH, graphAll } from './meta'

/** Gasto da conta por pais e dia (breakdown country), no mesmo valor convertido do gasto normal. */
export async function syncMetaCountry(opts: {
  dashboardId: string; accountId: string; accessToken: string; since: string; until: string
  convert: (cents: number, date: string) => number
}) {
  const { dashboardId, accountId, accessToken, since, until, convert } = opts
  const rows = await graphAll<MetaInsight>(
    `${GRAPH}/act_${accountId}/insights?level=account&fields=spend,impressions,clicks&breakdowns=country` +
    `&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}&time_increment=1&limit=500&access_token=${encodeURIComponent(accessToken)}`,
  )
  const stmts = rows.filter((r) => r.country && r.date_start).map((r) => ({
    sql: `INSERT INTO ad_country (dashboard_id, ad_account_id, date, country, spend_cents, impressions, clicks) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT (dashboard_id, ad_account_id, date, country) DO UPDATE SET spend_cents = excluded.spend_cents, impressions = excluded.impressions, clicks = excluded.clicks`,
    args: [dashboardId, accountId, r.date_start, String(r.country).toUpperCase(), convert(Math.round(parseFloat(r.spend || '0') * 100), r.date_start), parseInt(r.impressions || '0', 10) || 0, parseInt(r.clicks || '0', 10) || 0],
  }))
  for (let i = 0; i < stmts.length; i += 200) await db.batch(stmts.slice(i, i + 200), 'write')
}
