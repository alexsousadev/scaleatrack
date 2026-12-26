import { queryRows, run } from '../db/query'
import type { Args } from '../db/query'

export async function setRuleFlag(field: 'live' | 'enabled', on: boolean, dashboardId: string, id: string) {
  // Recomeca a contagem: por tempo, confere ja; com horario fixo, espera o proximo horario.
  const r = await run(`UPDATE rules SET ${field} = ?, last_run_at = NULL, last_result = NULL, started_at = ? WHERE id = ? AND dashboard_id = ?`, [on ? 1 : 0, new Date().toISOString(), id, dashboardId])
  return r.rowsAffected
}

/** O historico fica: e por ele que outra regra sabe o que pode reativar. */
export async function deleteRule(dashboardId: string, id: string) {
  await run(`UPDATE rule_runs SET rule_name = (SELECT name FROM rules WHERE id = ?1) WHERE rule_id = ?1 AND rule_name IS NULL AND dashboard_id = ?2`, [id, dashboardId])
  await run(`DELETE FROM rules WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
}

export function metaAccountsForCap(dashboardId: string) {
  return queryRows<{ account_id: string; name: string | null; currency: string | null }>(`SELECT account_id, name, currency FROM ad_accounts WHERE dashboard_id = ? AND enabled = 1 AND platform = 'meta'`, [dashboardId])
}

export type RuleCampaignRow = { object_id: string; name: string; active: number; account: string | null }

export function ruleCampaigns(dashboardId: string) {
  return queryRows<RuleCampaignRow>(
    `SELECT o.object_id, o.name, o.effective_status = 'ACTIVE' AS active, a.name AS account FROM ad_objects o
          JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id AND a.enabled = 1
          WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'campaign' AND COALESCE(o.effective_status, '') NOT IN ('ARCHIVED', 'DELETED')
          ORDER BY active DESC, o.name`,
    [dashboardId],
  )
}

export type RuleRunHistoryRow = {
  id: number; object_id: string; object_name: string; action: string; result: string; detail: string; created_at: string
  rule_name: string | null; rule_removed: number; level: string | null; account: string | null; adset: string | null
  campaign_id: string | null; campaign: string | null
}

export function ruleRunHistory(dashboardId: string, f: { ruleId?: string | null; result?: string | null; before?: number; limit: number }) {
  const where = ['h.dashboard_id = ?'], args: Args = [dashboardId]
  if (f.ruleId) { where.push('h.rule_id = ?'); args.push(f.ruleId) }
  if (f.result) { where.push('h.result = ?'); args.push(f.result) }
  if (f.before) { where.push('h.id < ?'); args.push(f.before) }
  return queryRows<RuleRunHistoryRow>(
    `SELECT h.id, h.object_id, h.object_name, h.action, h.result, h.detail, h.created_at,
                 COALESCE(r.name, h.rule_name) AS rule_name, r.id IS NULL AS rule_removed,
                 o.level, COALESCE(a.name, o.account_id) AS account, s.name AS adset,
                 CASE WHEN o.level = 'campaign' THEN o.object_id ELSE o.campaign_id END AS campaign_id, c.name AS campaign
          FROM rule_runs h
          LEFT JOIN rules r ON r.id = h.rule_id
          LEFT JOIN ad_objects o ON o.dashboard_id = h.dashboard_id AND o.platform = 'meta' AND o.object_id = h.object_id AND o.level IN ('campaign', 'adset', 'ad')
          LEFT JOIN ad_objects c ON c.dashboard_id = h.dashboard_id AND c.platform = 'meta' AND c.level = 'campaign' AND c.object_id = o.campaign_id AND o.level <> 'campaign'
          LEFT JOIN ad_objects s ON s.dashboard_id = h.dashboard_id AND s.platform = 'meta' AND s.level = 'adset' AND s.object_id = o.adset_id AND o.level = 'ad'
          LEFT JOIN ad_accounts a ON a.dashboard_id = h.dashboard_id AND a.platform = 'meta' AND a.account_id = o.account_id
          WHERE ${where.join(' AND ')} ORDER BY h.id DESC LIMIT ${f.limit}`,
    args,
  )
}

export function metaAccountNames(dashboardId: string) {
  return queryRows<{ account_id: string; name: string | null }>(`SELECT account_id, name FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1`, [dashboardId])
}

export async function setStopLossActive(dashboardId: string, id: string, active: boolean) {
  const r = await run(`UPDATE stop_losses SET active = ? WHERE id = ? AND dashboard_id = ?`, [active ? 1 : 0, id, dashboardId])
  return r.rowsAffected
}

export async function deleteStopLoss(dashboardId: string, id: string) {
  await run(`DELETE FROM stop_losses WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
}

/** A pessoa decidiu na mao: nenhuma regra reativa este item pelo que pausou antes. */
export async function releaseRuleRuns(dashboardId: string, objectId: string) {
  await run(`UPDATE rule_runs SET released = 1 WHERE dashboard_id = ? AND object_id = ?`, [dashboardId, objectId])
}
