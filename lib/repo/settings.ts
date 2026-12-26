import { queryOne, run } from '../db/query'

const domainKey = (dashboardId: string) => `tracking_domain:${dashboardId}`

export async function trackingDomain(dashboardId: string) {
  const r = await queryOne<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [domainKey(dashboardId)])
  return String(r?.value || '')
}

export async function saveTrackingDomain(dashboardId: string, value: string | null) {
  if (!value) await run(`DELETE FROM settings WHERE key = ?`, [domainKey(dashboardId)])
  else await run(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [domainKey(dashboardId), value])
}
