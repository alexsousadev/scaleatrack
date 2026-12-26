import { db, initDb } from './db'
import type { DbRow } from './db/query'

const n = (v: unknown) => Number(v || 0)
const ago = (min: number, now: number) => new Date(now - min * 60000).toISOString()

/** Movimento dos ultimos minutos: visitantes unicos, checkouts iniciados e vendas entrando. */
export async function liveNow(dashboardId: string, now = Date.now()) {
  await initDb()
  const t5 = ago(5, now), t15 = ago(15, now)
  const [v, c, o] = await Promise.all([
    db.execute({
      sql: `SELECT COUNT(DISTINCT CASE WHEN created_at >= ?2 THEN visitor_id END) AS v5, COUNT(DISTINCT visitor_id) AS v15
            FROM visits WHERE dashboard_id = ?1 AND created_at >= ?3`,
      args: [dashboardId, t5, t15],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS c15, SUM(created_at >= ?2) AS c5 FROM events WHERE dashboard_id = ?1 AND type = 'initiate_checkout' AND created_at >= ?3`,
      args: [dashboardId, t5, t15],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS s15, SUM(created_at >= ?2) AS s5, COALESCE(SUM(net_cents), 0) AS net
            FROM orders WHERE dashboard_id = ?1 AND parent_id IS NULL AND status = 'paid' AND created_at >= ?3`,
      args: [dashboardId, t5, t15],
    }),
  ])
  const a: DbRow = v.rows[0] ?? {}, b: DbRow = c.rows[0] ?? {}, d: DbRow = o.rows[0] ?? {}
  return {
    visitors5: n(a.v5), visitors15: n(a.v15),
    checkouts5: n(b.c5), checkouts15: n(b.c15),
    sales5: n(d.s5), sales15: n(d.s15), revenue15: n(d.net),
    at: new Date(now).toISOString(),
  }
}
