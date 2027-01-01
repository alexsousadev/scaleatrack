import { db, initDb } from './db'
import { errMessage } from './errors'

/** Teto de paginas distintas por operacao: o endereco vem de fora e nao pode encher o banco. */
const MAX_ROWS = 200

/** Registra uma visita vinda de dominio nao liberado. Nunca lanca: nao pode atrapalhar a resposta do coletor. */
export async function recordClone(dashboardId: string, offerId: string | null, pixelId: string, rawUrl: string | null, now: string) {
  try {
    if (!rawUrl) return
    const u = new URL(rawUrl)
    if (!/^https?:$/.test(u.protocol)) return
    const domain = u.hostname.toLowerCase().slice(0, 253)
    const url = `${u.origin}${u.pathname}`.slice(0, 300)
    await initDb()
    await db.execute({
      sql: `INSERT INTO clone_hits (dashboard_id, offer_id, pixel_id, domain, url, hits, first_at, last_at)
            SELECT ?1, ?2, ?3, ?4, ?5, 1, ?6, ?6
            WHERE (SELECT COUNT(*) FROM clone_hits WHERE dashboard_id = ?1) < ${MAX_ROWS}
               OR EXISTS (SELECT 1 FROM clone_hits WHERE dashboard_id = ?1 AND domain = ?4 AND url = ?5)
            ON CONFLICT (dashboard_id, domain, url) DO UPDATE SET hits = hits + 1, last_at = excluded.last_at`,
      args: [dashboardId, offerId ?? '', pixelId, domain, url, now],
    })
  } catch (e) {
    console.warn('Clone:', errMessage(e))
  }
}

export async function listClones(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT c.domain, c.url, c.hits, c.first_at, c.last_at, o.name AS offer FROM clone_hits c
          LEFT JOIN offers o ON o.id = c.offer_id AND o.dashboard_id = c.dashboard_id
          WHERE c.dashboard_id = ? ORDER BY c.last_at DESC LIMIT ${MAX_ROWS}`,
    args: [dashboardId],
  })
  return r.rows.map((x) => ({ domain: String(x.domain), url: String(x.url), hits: Number(x.hits), firstAt: String(x.first_at), lastAt: String(x.last_at), offer: x.offer ? String(x.offer) : '' }))
}

export async function dismissClone(dashboardId: string, domain: string) {
  await initDb()
  await db.execute({ sql: `DELETE FROM clone_hits WHERE dashboard_id = ? AND domain = ?`, args: [dashboardId, domain] })
}
