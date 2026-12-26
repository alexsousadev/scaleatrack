import { queryRows } from '../db/query'

export function searchCampaigns(dashboardId: string, like: string) {
  return queryRows<{ object_id: string; name: string }>(`SELECT object_id, name FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level = 'campaign' AND name LIKE ? ESCAPE '\\' ORDER BY (effective_status = 'ACTIVE') DESC LIMIT 6`, [dashboardId, like])
}

export function searchOrders(dashboardId: string, like: string) {
  return queryRows<{ id: string; customer_name: string | null; customer_email: string | null; external_id: string; status: string }>(
    `SELECT id, customer_name, customer_email, external_id, status FROM orders
            WHERE dashboard_id = ? AND (customer_name LIKE ? ESCAPE '\\' OR customer_email LIKE ? ESCAPE '\\' OR customer_phone LIKE ? ESCAPE '\\' OR external_id LIKE ? ESCAPE '\\')
            ORDER BY created_at DESC LIMIT 6`,
    [dashboardId, like, like, like, like],
  )
}
