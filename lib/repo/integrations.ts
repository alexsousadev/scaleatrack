import { queryOne, queryRows, run } from '../db/query'
import type { Args } from '../db/query'
import { invalidateSummaries } from '../summary-cache'

/* ---------- api_tokens ---------- */

export type ApiTokenListRow = { id: string; name: string; platform: string; currency: string; token: string; enabled: number; last_used_at: string | null; created_at: string }

export function listApiTokens(dashboardId: string) {
  return queryRows<ApiTokenListRow>(
    `SELECT id, name, platform, currency, token, enabled, last_used_at, created_at
          FROM api_tokens WHERE dashboard_id = ? ORDER BY created_at DESC`,
    [dashboardId],
  )
}

export async function countApiTokens(dashboardId: Args[number]) {
  return Number((await queryOne<{ total: number }>(`SELECT COUNT(*) AS total FROM api_tokens WHERE dashboard_id = ?`, [dashboardId]))?.total || 0)
}

export async function insertApiToken(id: string, dashboardId: Args[number], name: string, platform: string, token: string) {
  await run(`INSERT INTO api_tokens (id, dashboard_id, name, platform, token) VALUES (?,?,?,?,?)`, [id, dashboardId, name, platform, token])
}

export async function setApiTokenCurrency(id: string, currency: string) {
  await run(`UPDATE api_tokens SET currency = ? WHERE id = ?`, [currency, id])
}

export async function deleteApiToken(id: string) {
  await run(`DELETE FROM api_tokens WHERE id = ?`, [id])
}

/* ---------- webhooks ---------- */

export type WebhookListRow = { id: string; name: string; platform: string; currency: string; enabled: number; created_at: string }
export type WebhookEventRow = { platform: string; event: string; result: string; total: number; last_at: string; sample: string | null }

export function listWebhooks(dashboardId: string) {
  return queryRows<WebhookListRow>(`SELECT id, name, platform, currency, enabled, created_at FROM webhooks WHERE dashboard_id = ? ORDER BY created_at DESC`, [dashboardId])
}

export function webhookEventSummary(dashboardId: string) {
  return queryRows<WebhookEventRow>(`SELECT platform, event, result, SUM(total) AS total, MAX(last_at) AS last_at, MAX(sample) AS sample FROM webhook_log WHERE dashboard_id = ? GROUP BY platform, event, result ORDER BY last_at DESC`, [dashboardId])
}

export async function insertWebhook(id: string, dashboardId: Args[number], name: string, platform: string, secret: Args[number]) {
  await run(`INSERT INTO webhooks (id, dashboard_id, name, platform, secret) VALUES (?,?,?,?,?)`, [id, dashboardId, name, platform, secret])
}

export async function setWebhookCurrency(id: string, currency: string) {
  await run(`UPDATE webhooks SET currency = ? WHERE id = ?`, [currency, id])
}

export async function webhookExists(id: string) {
  return !!(await queryOne(`SELECT dashboard_id FROM webhooks WHERE id = ?`, [id]))
}

export async function deleteWebhook(id: string) {
  await run(`DELETE FROM webhooks WHERE id = ?`, [id])
}

/* ---------- ad_accounts ---------- */

export type AdAccountListRow = {
  id: string; platform: string; profile_name: string | null; business_id: string | null; business_name: string | null; account_id: string; name: string | null
  currency: string; spend_currency_set: string | null; tax_percent: number | null; account_status: number | null; enabled: number
  insights_synced_at: string | null; token_expires_at: string | null; active_campaigns: number
}

export function listAdAccounts(dashboardId: string) {
  return queryRows<AdAccountListRow>(
    `SELECT id, platform, profile_name, business_id, business_name, account_id, name, currency, spend_currency_set, tax_percent, account_status, enabled, insights_synced_at, token_expires_at,
                 (SELECT COUNT(*) FROM ad_objects o WHERE o.dashboard_id = ad_accounts.dashboard_id AND o.account_id = ad_accounts.account_id
                    AND o.level = 'campaign' AND o.effective_status = 'ACTIVE') AS active_campaigns
          FROM ad_accounts WHERE dashboard_id = ? ORDER BY platform, name`,
    [dashboardId],
  )
}

export type CopiableAccountRow = {
  platform: string; profile_name: string | null; business_id: string | null; business_name: string | null; account_id: string
  name: string | null; currency: string; account_status: number | null; access_token: string | null
}

export function copiableAccounts(dashboardId: Args[number]) {
  return queryRows<CopiableAccountRow>(
    `SELECT platform, profile_name, business_id, business_name, account_id, name, currency, account_status, access_token
            FROM ad_accounts WHERE dashboard_id = ?`,
    [dashboardId],
  )
}

export async function copyAdAccount(id: string, dashboardId: Args[number], a: CopiableAccountRow) {
  await run(
    `INSERT INTO ad_accounts (id, dashboard_id, platform, profile_name, business_id, business_name, account_id, name, currency, account_status, access_token, enabled)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT (dashboard_id, platform, account_id) DO NOTHING`,
    [id, dashboardId, a.platform, a.profile_name, a.business_id, a.business_name, a.account_id, a.name, a.currency, a.account_status, a.access_token],
  )
}

export async function adAccountExists(id: Args[number]) {
  return !!(await queryOne(`SELECT dashboard_id FROM ad_accounts WHERE id = ?`, [id]))
}

/** Mudou: a versao zerada faz a proxima sincronizacao refazer os 90 dias. */
export async function setAccountSpendConfig(id: Args[number], currency: string, tax: number) {
  await run(
    `UPDATE ad_accounts SET insights_version = 0, spend_currency_set = NULLIF(?, currency), tax_percent = ?
            WHERE id = ? AND (COALESCE(spend_currency_set, currency) <> ? OR tax_percent <> ?)`,
    [currency, tax, id, currency, tax],
  )
  invalidateSummaries()
}

export async function setAdAccountEnabled(id: Args[number], enabled: boolean) {
  await run(`UPDATE ad_accounts SET enabled = ? WHERE id = ?`, [enabled ? 1 : 0, id])
  invalidateSummaries()
}

export async function setBillingThreshold(id: Args[number], cents: number) {
  await run(`UPDATE ad_accounts SET billing_threshold_cents = ? WHERE id = ?`, [cents, id])
}

/* ---------- product_costs ---------- */

export type ProductCostListRow = { dashboard_id: string; product_name: string; cost_cents: number; tax_percent: number }

export function listProductCosts(dashboardId: string) {
  return queryRows<ProductCostListRow>(`SELECT * FROM product_costs WHERE dashboard_id = ?`, [dashboardId])
}

export function orderedProductNames(dashboardId: string) {
  return queryRows<{ product_name: string }>(`SELECT DISTINCT product_name FROM order_items WHERE dashboard_id = ? ORDER BY product_name`, [dashboardId])
}

export async function upsertProductCost(dashboardId: Args[number], productName: Args[number], costCents: number, taxPercent: number) {
  await run(
    `INSERT INTO product_costs (dashboard_id, product_name, cost_cents, tax_percent) VALUES (?,?,?,?)
          ON CONFLICT (dashboard_id, product_name) DO UPDATE SET cost_cents = excluded.cost_cents, tax_percent = excluded.tax_percent`,
    [dashboardId, productName, costCents, taxPercent],
  )
  invalidateSummaries()
}

/** Recalcula pedidos ja gravados, senao o custo so vale daqui pra frente. */
export async function applyProductCostToOrders(dashboardId: Args[number], productName: Args[number], costCents: number, taxPercent: number) {
  await run(
    `UPDATE orders SET
              cost_cents = ?,
              tax_cents = CAST(net_cents * ? / 100 AS INTEGER)
            WHERE dashboard_id = ?
              AND id IN (SELECT order_id FROM order_items WHERE dashboard_id = ? AND product_name = ?)`,
    [costCents, taxPercent, dashboardId, dashboardId, productName],
  )
  invalidateSummaries()
}

/* ---------- mcp ---------- */

export function listMcpConnections(dashboardId: string) {
  return queryRows<{ id: string; name: string; created_at: string; last_used_at: string | null }>(
    `SELECT id, client_name AS name, created_at, last_used_at FROM mcp_tokens WHERE dashboard_id = ? ORDER BY created_at DESC`,
    [dashboardId],
  )
}

export function listMcpActivity(dashboardId: string) {
  return queryRows<{ id: string; name: string; tool: string; ok: number; ms: number | null; created_at: string }>(
    `SELECT id, client_name AS name, tool, ok, ms, created_at FROM mcp_calls WHERE dashboard_id = ? ORDER BY created_at DESC LIMIT 50`,
    [dashboardId],
  )
}

export async function deleteMcpToken(id: string, dashboardId: string) {
  await run(`DELETE FROM mcp_tokens WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
}

/* ---------- outbound_hooks ---------- */

export async function setOutboundHookActive(dashboardId: string, id: string, active: boolean) {
  await run(`UPDATE outbound_hooks SET active = ? WHERE dashboard_id = ? AND id = ?`, [active ? 1 : 0, dashboardId, id])
}

export async function deleteOutboundHook(dashboardId: string, id: string) {
  await run(`DELETE FROM outbound_hooks WHERE dashboard_id = ? AND id = ?`, [dashboardId, id])
}
