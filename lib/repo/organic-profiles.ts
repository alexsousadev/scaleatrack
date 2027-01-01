import { queryOne, queryRows, run } from '../db/query'

export type ProfileRow = {
  id: string; dashboard_id: string; handle: string; name: string; niche: string; platform: string; language: string; status: string
  product: string; price_cents: number; bio_link: string; organic_link_id: string | null; followers: number; notes: string; folder: string
  created_at: string; updated_at: string
}
export type PostRow = {
  id: string; dashboard_id: string; profile_id: string; code: string; title: string; cta_word: string; status: string; script_path: string
  video_path: string; post_url: string; planned_date: string | null; posted_at: string | null; views: number; comments: number; saves: number
  notes: string; created_at: string; updated_at: string
}
export type ProfileInput = Pick<ProfileRow, 'handle' | 'name' | 'niche' | 'platform' | 'language' | 'status' | 'product' | 'price_cents' | 'bio_link' | 'organic_link_id' | 'followers' | 'notes' | 'folder'>
export type PostInput = Pick<PostRow, 'profile_id' | 'code' | 'title' | 'cta_word' | 'status' | 'script_path' | 'video_path' | 'post_url' | 'planned_date' | 'posted_at' | 'views' | 'comments' | 'saves' | 'notes'>

export const listProfiles = (dashboardId: string) =>
  queryRows<ProfileRow>(`SELECT * FROM organic_profiles WHERE dashboard_id = ? ORDER BY created_at, handle`, [dashboardId])
export const profileById = (dashboardId: string, id: string) =>
  queryOne<ProfileRow>(`SELECT * FROM organic_profiles WHERE dashboard_id = ? AND id = ?`, [dashboardId, id])

const P_COLS = ['handle', 'name', 'niche', 'platform', 'language', 'status', 'product', 'price_cents', 'bio_link', 'organic_link_id', 'followers', 'notes', 'folder'] as const
export async function insertProfile(id: string, dashboardId: string, p: ProfileInput) {
  await run(`INSERT INTO organic_profiles (id, dashboard_id, ${P_COLS.join(', ')}) VALUES (?, ?, ${P_COLS.map(() => '?').join(', ')})`, [id, dashboardId, ...P_COLS.map((c) => p[c])])
}
export async function updateProfile(id: string, dashboardId: string, p: ProfileInput) {
  return (await run(`UPDATE organic_profiles SET ${P_COLS.map((c) => `${c} = ?`).join(', ')}, updated_at = datetime('now') WHERE dashboard_id = ? AND id = ?`, [...P_COLS.map((c) => p[c]), dashboardId, id])).rowsAffected
}
export async function deleteProfile(dashboardId: string, id: string) {
  await run(`DELETE FROM organic_posts WHERE dashboard_id = ? AND profile_id = ?`, [dashboardId, id])
  return (await run(`DELETE FROM organic_profiles WHERE dashboard_id = ? AND id = ?`, [dashboardId, id])).rowsAffected
}

export const listPosts = (dashboardId: string) =>
  queryRows<PostRow>(`SELECT * FROM organic_posts WHERE dashboard_id = ? ORDER BY COALESCE(planned_date, posted_at, created_at) DESC, code DESC`, [dashboardId])

const Q_COLS = ['profile_id', 'code', 'title', 'cta_word', 'status', 'script_path', 'video_path', 'post_url', 'planned_date', 'posted_at', 'views', 'comments', 'saves', 'notes'] as const
export async function insertPost(id: string, dashboardId: string, p: PostInput) {
  await run(`INSERT INTO organic_posts (id, dashboard_id, ${Q_COLS.join(', ')}) VALUES (?, ?, ${Q_COLS.map(() => '?').join(', ')})`, [id, dashboardId, ...Q_COLS.map((c) => p[c])])
}
export async function updatePost(id: string, dashboardId: string, p: PostInput) {
  return (await run(`UPDATE organic_posts SET ${Q_COLS.map((c) => `${c} = ?`).join(', ')}, updated_at = datetime('now') WHERE dashboard_id = ? AND id = ?`, [...Q_COLS.map((c) => p[c]), dashboardId, id])).rowsAffected
}
export async function deletePost(dashboardId: string, id: string) {
  return (await run(`DELETE FROM organic_posts WHERE dashboard_id = ? AND id = ?`, [dashboardId, id])).rowsAffected
}
