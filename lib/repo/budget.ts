import { queryRows } from '../db/query'

export function metaAccountCurrencies(dashboardId: string) {
  return queryRows<{ account_id: string; name: string | null; currency: string | null }>(`SELECT account_id, name, currency FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta'`, [dashboardId])
}

export type ActiveBudgetRow = { campaign_id: string; account_id: string; name: string | null; cents: number }

/** CBO no orcamento da campanha, ABO nos conjuntos: soma os dois niveis ativos. */
export function activeDailyBudgets(dashboardId: string) {
  return queryRows<ActiveBudgetRow>(
    `SELECT COALESCE(o.campaign_id, o.object_id) AS campaign_id, o.account_id, MAX(c.name) AS name, SUM(o.daily_budget_cents) AS cents
              FROM ad_objects o LEFT JOIN ad_objects c ON c.dashboard_id = o.dashboard_id AND c.level = 'campaign' AND c.object_id = COALESCE(o.campaign_id, o.object_id)
             WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level IN ('campaign', 'adset')
               AND o.effective_status = 'ACTIVE' AND o.daily_budget_cents > 0
               -- Conta pedindo pagamento ou bloqueada (account_status <> 1) nao entrega: nao conta.
               AND NOT EXISTS (SELECT 1 FROM ad_accounts a WHERE a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id
                                AND (a.enabled = 0 OR (a.account_status IS NOT NULL AND a.account_status <> 1)))
             GROUP BY COALESCE(o.campaign_id, o.object_id), o.account_id`,
    [dashboardId],
  )
}

export function doneLaunches(dashboardId: string) {
  return queryRows<{ id: string; name: string; config: string; result: string | null }>(`SELECT id, name, config, result FROM launches WHERE dashboard_id = ? AND status = 'done' ORDER BY updated_at DESC LIMIT 200`, [dashboardId])
}
