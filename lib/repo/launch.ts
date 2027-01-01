import { queryOne, queryRows, run } from '../db/query'
import type { Args } from '../db/query'

export type LaunchRecord = { id: string; name: string; status: string; config: string; result: string; updated_at: string }

export function getLaunch(id: string, dashboardId: string) {
  return queryOne<LaunchRecord>(`SELECT * FROM launches WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
}

export function recentLaunches(dashboardId: string) {
  return queryRows<LaunchRecord>(`SELECT * FROM launches WHERE dashboard_id = ? ORDER BY updated_at DESC LIMIT 60`, [dashboardId])
}

export type LaunchAccountRow = { id: string; name: string; currency: string; status: number | null; enabled: number }

export function launchAccounts(dashboardId: string) {
  return queryRows<LaunchAccountRow>(
    `SELECT account_id AS id, name, currency, account_status AS status, enabled FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND access_token <> ''
          ORDER BY enabled DESC, (SELECT COUNT(*) FROM ad_objects o WHERE o.dashboard_id = ad_accounts.dashboard_id AND o.account_id = ad_accounts.account_id AND o.level = 'campaign' AND o.effective_status = 'ACTIVE') DESC, name`,
    [dashboardId],
  )
}

export function offerPixelIds(dashboardId: string) {
  return queryRows<{ offer_id: string; platform_pixel_id: string }>(`SELECT p.offer_id, t.platform_pixel_id FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.dashboard_id = ? AND p.offer_id IS NOT NULL`, [dashboardId])
}

/** Orcamento diario do que ja esta rodando (CBO na campanha, ABO no conjunto), para prever o gasto do dia. */
export function runningBudgets(dashboardId: string) {
  return queryRows<{ campaign_id: string | null; account_id: string; cents: number }>(
    `SELECT COALESCE(o.campaign_id, o.object_id) AS campaign_id, o.account_id, SUM(o.daily_budget_cents) AS cents FROM ad_objects o
            WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level IN ('campaign', 'adset')
              AND o.effective_status = 'ACTIVE' AND o.daily_budget_cents > 0
              AND NOT EXISTS (SELECT 1 FROM ad_accounts a WHERE a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id
                               AND (a.enabled = 0 OR (a.account_status IS NOT NULL AND a.account_status <> 1)))
              GROUP BY COALESCE(o.campaign_id, o.object_id), o.account_id`,
    [dashboardId],
  )
}

/** Devolve as linhas afetadas: 0 quando o rascunho ja comecou a ser enviado. */
export async function updateLaunchDraft(id: Args[number], dashboardId: Args[number], name: string, config: string, template: boolean) {
  const r = await run(`UPDATE launches SET name = ?, config = ?, updated_at = datetime('now') WHERE id = ? AND dashboard_id = ? AND status = ?`, [name, config, id, dashboardId, template ? 'template' : 'draft'])
  return r.rowsAffected
}

export async function insertLaunchDraft(id: string, dashboardId: Args[number], name: string, template: boolean, config: string) {
  await run(`INSERT INTO launches (id, dashboard_id, name, status, config) VALUES (?,?,?,?,?)`, [id, dashboardId, name, template ? 'template' : 'draft', config])
}

export async function deleteLaunch(id: string, dashboardId: string) {
  const r = await run(`DELETE FROM launches WHERE id = ? AND dashboard_id = ? AND (status != 'publishing' OR updated_at < datetime('now', '-3 minutes'))`, [id, dashboardId])
  return r.rowsAffected
}
