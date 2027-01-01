import { db, initDb } from '../db'
import type { DbRow } from '../db/query'

/** Peso de cada dado no EMQ estimado (soma 10). A Meta nao publica a formula: e uma aproximacao. */
export const QUALITY_FIELDS = [
  { key: 'em', label: 'E-mail', paths: ['email'], weight: 2.5, tip: 'Maior peso na Meta. Garanta que o gateway envie o e-mail do comprador.' },
  { key: 'fbc', label: 'fbc (clique)', paths: ['fbc'], weight: 2, tip: 'Vem do fbclid do anúncio. Falta quando a venda não passa pelo script ou o link perde o fbclid.' },
  { key: 'fbp', label: 'fbp (navegador)', paths: ['fbp'], weight: 1.5, tip: 'Cookie do pixel. Instale o t.js na página de vendas para cobrir mais compras.' },
  { key: 'ph', label: 'Telefone', paths: ['phone'], weight: 1, tip: 'Peça o telefone no checkout ou ative o campo no gateway.' },
  { key: 'ip', label: 'IP', paths: ['ip'], weight: 1, tip: 'Sem IP o pixel perde correspondência. Confira a regra de IP do pixel.' },
  { key: 'ua', label: 'User agent', paths: ['userAgent'], weight: 0.5, tip: 'Vem da visita na página. Falta em vendas sem jornada.' },
  { key: 'fn', label: 'Nome', paths: ['firstName'], weight: 0.5, tip: 'Costuma vir junto com o e-mail.' },
  { key: 'ext', label: 'ID do visitante', paths: ['visitorId'], weight: 0.5, tip: 'Liga a visita à compra. Depende do código de rastreio no checkout.' },
  { key: 'loc', label: 'Cidade/CEP', paths: ['city', 'state', 'zip'], weight: 0.5, tip: 'Cidade, estado ou CEP elevam o EMQ. Vem da visita e do endereço no checkout.' },
] as const

const has = (paths: readonly string[]) => `SUM(${paths.map((p) => `COALESCE(json_extract(q.payload, '$.${p}'), '') <> ''`).join(' OR ')})`

export type QualityRow = {
  pixelId: string; pixel: string; offer: string | null; total: number
  rates: Record<string, number>; emq: number
}

/** % das compras (Purchase) com cada dado, por pixel, em 7 e 30 dias. */
export async function getPixelQuality(dashboardId: string) {
  await initDb()
  const out: Record<'7' | '30', QualityRow[]> = { '7': [], '30': [] }
  for (const days of [7, 30] as const) {
    const res = await db.execute({
      sql: `SELECT q.pixel_id AS id, p.name AS pixel, o.name AS offer, COUNT(*) AS total,
                   ${QUALITY_FIELDS.map((f) => `${has(f.paths)} AS ${f.key}`).join(', ')}
            FROM capi_queue q JOIN pixels p ON p.id = q.pixel_id LEFT JOIN offers o ON o.id = p.offer_id
            WHERE q.dashboard_id = ? AND q.event_name = 'Purchase' AND q.created_at >= datetime('now', ?)
            GROUP BY q.pixel_id ORDER BY total DESC`,
      args: [dashboardId, `-${days} days`],
    })
    out[String(days) as '7' | '30'] = res.rows.map((r) => {
      const total = Number(r.total)
      const rates = Object.fromEntries(QUALITY_FIELDS.map((f) => [f.key, total ? Number(r[f.key] || 0) / total : 0]))
      const emq = QUALITY_FIELDS.reduce((s, f) => s + f.weight * rates[f.key], 0)
      return { pixelId: String(r.id), pixel: String(r.pixel), offer: r.offer ? String(r.offer) : null, total, rates, emq: Math.round(emq * 10) / 10 }
    })
  }
  return { fields: QUALITY_FIELDS.map(({ key, label, weight, tip }) => ({ key, label, weight, tip })), quality: out }
}

/** Meta recusa eventos com mais de 7 dias: so esses podem voltar para a fila. */
export async function failedRecoverable(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT COUNT(*) AS c FROM capi_queue WHERE dashboard_id = ? AND status = 'failed' AND created_at >= datetime('now', '-7 days')`,
    args: [dashboardId],
  })
  return Number((r.rows[0] as DbRow)?.c || 0)
}

export async function requeueFailed(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `UPDATE capi_queue SET status = 'pending', attempts = 0, last_error = NULL, next_attempt_at = datetime('now')
          WHERE dashboard_id = ? AND status = 'failed' AND created_at >= datetime('now', '-7 days')`,
    args: [dashboardId],
  })
  return r.rowsAffected
}
