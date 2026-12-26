import { queryOne, queryRows, run } from '../db/query'
import type { NotificationRow } from '../db/types'

export async function latestNotificationId() {
  const r = await queryOne<{ id: number }>('SELECT COALESCE(MAX(id), 0) AS id FROM notifications')
  return Number(r?.id)
}

export function notificationsAfter(cursor: number) {
  return queryRows<Pick<NotificationRow, 'id' | 'dashboard_id' | 'kind' | 'title' | 'body' | 'silent'>>('SELECT id, dashboard_id, kind, title, body, silent FROM notifications WHERE id > ? ORDER BY id LIMIT 50', [cursor])
}

export async function saveSubscription(endpoint: string, subscription: string) {
  await run('INSERT INTO push_subscriptions (endpoint, subscription) VALUES (?, ?) ON CONFLICT (endpoint) DO UPDATE SET subscription = excluded.subscription', [endpoint, subscription])
}

export async function deleteSubscription(endpoint: string) {
  await run('DELETE FROM push_subscriptions WHERE endpoint = ?', [endpoint])
}

export function todaysSaleNotifications() {
  return queryRows<{ dedupe_key: string; title: string; body: string }>(`
    SELECT n.dedupe_key, n.title, n.body FROM notifications n JOIN dashboards d ON d.id = n.dashboard_id
    WHERE n.kind = 'sale'
      AND date(n.created_at, printf('%+d hours', COALESCE(d.tz_offset, -3))) = date('now', printf('%+d hours', COALESCE(d.tz_offset, -3)))
    ORDER BY n.created_at ASC LIMIT 60`)
}
