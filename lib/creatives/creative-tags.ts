import { db, initDb } from '../db'
export { PRESET_TAGS, MAX_TAGS, cleanTag } from './creative-tags-config'
import { MAX_TAGS } from './creative-tags-config'

export async function listTags(dashboardId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT creative_key, tag FROM creative_tags WHERE dashboard_id = ?`, args: [dashboardId] })
  const out: Record<string, string[]> = {}
  for (const row of r.rows as any[]) (out[String(row.creative_key)] ||= []).push(String(row.tag))
  return out
}

export async function setTag(dashboardId: string, key: string, tag: string, on: boolean) {
  await initDb()
  if (!on) {
    await db.execute({ sql: `DELETE FROM creative_tags WHERE dashboard_id = ? AND creative_key = ? AND tag = ?`, args: [dashboardId, key, tag] })
    return true
  }
  const have = await db.execute({ sql: `SELECT tag FROM creative_tags WHERE dashboard_id = ? AND creative_key = ?`, args: [dashboardId, key] })
  const tags = (have.rows as any[]).map((r) => String(r.tag))
  if (tags.includes(tag)) return true
  if (tags.length >= MAX_TAGS) return false
  await db.execute({ sql: `INSERT INTO creative_tags (dashboard_id, creative_key, tag) VALUES (?,?,?) ON CONFLICT DO NOTHING`, args: [dashboardId, key, tag] })
  return true
}
