import { invalidateOffers } from '../offers/offers-cache'
import { queryOne, queryRows, run, runBatch } from '../db/query'
import type { Args } from '../db/query'

export type DashboardListRow = { id: string; name: string; color: string | null; currency: string; tz_offset: number; view_type: string; is_default: number; created_at: string }

export function listDashboards() {
  return queryRows<DashboardListRow>(`SELECT * FROM dashboards ORDER BY is_default DESC, created_at`)
}

export async function dashboardRowExists(id: string) {
  return !!(await queryOne(`SELECT 1 FROM dashboards WHERE id = ?`, [id]))
}

export async function insertDashboard(id: string, name: string, color: string | null, currency: Args[number], tzOffset: Args[number], viewType: Args[number]) {
  await run(`INSERT INTO dashboards (id, name, color, currency, tz_offset, view_type) VALUES (?,?,?,?,?,?)`, [id, name, color, currency, tzOffset, viewType])
}

export async function renameDashboard(id: Args[number], name: string) {
  await run(`UPDATE dashboards SET name = ? WHERE id = ?`, [name, id])
}

export async function setDashboardColor(id: Args[number], color: string) {
  await run(`UPDATE dashboards SET color = ? WHERE id = ?`, [color, id])
}

export async function setDefaultDashboard(id: Args[number]) {
  await run(`UPDATE dashboards SET is_default = (id = ?)`, [id])
}

export function dashboardDeletionFacts(id: string) {
  return queryOne<{ total: number; orders: number }>(`SELECT (SELECT COUNT(*) FROM dashboards) AS total, (SELECT COUNT(*) FROM orders WHERE dashboard_id = ?) AS orders`, [id])
}

/** Toda tabela com dashboard_id: o que sobrasse ficaria orfao (tokens MCP, regras, rascunhos...). */
const DASHBOARD_TABLES = ['webhooks', 'api_tokens', 'ad_accounts', 'ad_objects', 'ad_insights', 'offers', 'offer_links', 'ad_hourly', 'ad_media', 'pixels', 'capi_queue', 'visits', 'events', 'expenses', 'product_costs', 'notifications',
  'rules', 'rule_runs', 'launches', 'mcp_tokens', 'mcp_codes', 'mcp_calls', 'webhook_log', 'recovery_emails', 'order_items']

export async function deleteDashboardCascade(id: string) {
  invalidateOffers(id)
  await runBatch([
    { sql: `DELETE FROM pixel_targets WHERE pixel_id IN (SELECT id FROM pixels WHERE dashboard_id = ?)`, args: [id] },
    ...DASHBOARD_TABLES.map((t) => ({ sql: `DELETE FROM ${t} WHERE dashboard_id = ?`, args: [id] })),
    { sql: `DELETE FROM dashboards WHERE id = ?`, args: [id] },
  ])
}

export async function dashboardTzOffset(id: string) {
  const r = await queryOne<{ tz_offset: number | null }>(`SELECT tz_offset FROM dashboards WHERE id = ?`, [id])
  return Number(r?.tz_offset ?? -3)
}
