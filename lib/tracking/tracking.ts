import { db, initDb } from '../db'
import { typedRows } from '../db/query'
import { domainAllowed } from './attribution'
import type { Range } from '../metrics'
import { splitNameId } from './utm'

type SaleRow = { id: string; visitor_id: string; created_at: string; net_cents: number; utm_campaign: string | null; utm_content: string | null; product: string | null }
type TouchRow = { visitor_id: string; created_at: string; utm_source: string | null; utm_campaign: string | null; utm_content: string | null; referrer: string | null }
type AdTagRow = { id: string; name: string; url_tags: string | null; account: string | null }
type PixelHealthRow = { id: string; name: string; offer_id: string | null; offer: string | null; allowed_domain: string | null; test_code: string | null; has_token: number }

const n = (v: unknown) => Number(v || 0)

/** Cobertura, saude dos envios, funil por anuncio e jornada das vendas no periodo. */
export async function getTracking(dashboardId: string, range: Range) {
  await initDb()
  const period = [dashboardId, range.fromUtc, range.toUtc]
  const inPeriod = `dashboard_id = ? AND created_at BETWEEN ? AND ?`

  const [coverage, visitTotals, events, queue, errors, ads, pixels, visitRows, icRows, orderRows] = await Promise.all([
    db.execute({
      sql: `SELECT COALESCE(integration_name, platform) AS source, COUNT(*) AS total,
                   SUM(campaign_id IS NOT NULL) AS campaign, SUM(ad_id IS NOT NULL) AS ad,
                   SUM(visitor_id IS NOT NULL) AS visitor
            FROM orders WHERE ${inPeriod} AND status = 'paid' GROUP BY 1 ORDER BY total DESC`,
      args: period,
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_id) AS visitors, SUM(fbp IS NOT NULL) AS fbp,
                   SUM(fbclid IS NOT NULL) AS clicks, SUM(fbclid IS NOT NULL AND fbc IS NOT NULL) AS fbc
            FROM visits WHERE ${inPeriod}`,
      args: period,
    }),
    db.execute({ sql: `SELECT type, COUNT(*) AS total, MAX(created_at) AS last FROM events WHERE ${inPeriod} GROUP BY type`, args: period }),
    // capi_queue usa datetime('now') (com espaco): compara no mesmo formato.
    db.execute({
      sql: `SELECT event_name, SUM(status = 'sent') AS sent, SUM(status IN ('pending','sending')) AS pending, SUM(status = 'failed') AS failed
            FROM capi_queue WHERE dashboard_id = ? AND created_at BETWEEN datetime(?) AND datetime(?) GROUP BY event_name`,
      args: period,
    }),
    db.execute({
      sql: `SELECT last_error AS error, COUNT(*) AS total FROM capi_queue
            WHERE dashboard_id = ? AND created_at BETWEEN datetime(?) AND datetime(?) AND last_error IS NOT NULL
            GROUP BY last_error ORDER BY total DESC LIMIT 5`,
      args: period,
    }),
    db.execute({
      sql: `SELECT o.object_id AS id, o.name, o.url_tags, a.name AS account
            FROM ad_objects o JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id
            WHERE o.dashboard_id = ? AND o.level = 'ad' AND o.effective_status = 'ACTIVE' AND a.enabled = 1`,
      args: [dashboardId],
    }),
    db.execute({
      sql: `SELECT p.id, p.name, p.offer_id, o.name AS offer, p.allowed_domain, t.test_code, (t.capi_token IS NOT NULL AND t.capi_token <> '') AS has_token
            FROM pixels p LEFT JOIN pixel_targets t ON t.pixel_id = p.id LEFT JOIN offers o ON o.id = p.offer_id
            WHERE p.dashboard_id = ? AND p.enabled = 1`,
      args: [dashboardId],
    }),
    db.execute({
      sql: `SELECT utm_content, COUNT(DISTINCT visitor_id) AS visitors FROM visits
            WHERE ${inPeriod} AND utm_content IS NOT NULL GROUP BY utm_content`,
      args: period,
    }),
    // Checkout iniciado conta pro ultimo anuncio que trouxe a pessoa.
    db.execute({
      sql: `SELECT ad, COUNT(*) AS checkouts FROM (
              SELECT e.visitor_id, (SELECT v.utm_content FROM visits v
                WHERE v.dashboard_id = e.dashboard_id AND v.visitor_id = e.visitor_id AND v.utm_content IS NOT NULL
                  AND v.created_at <= e.created_at ORDER BY v.created_at DESC LIMIT 1) AS ad
              FROM events e WHERE e.dashboard_id = ? AND e.created_at BETWEEN ? AND ? AND e.type = 'initiate_checkout'
              GROUP BY e.visitor_id
            ) WHERE ad IS NOT NULL GROUP BY ad`,
      args: period,
    }),
    db.execute({
      sql: `SELECT ad_id, SUM(parent_id IS NULL) AS sales, SUM(net_cents) AS revenue FROM orders
            WHERE ${inPeriod} AND status = 'paid' AND ad_id IS NOT NULL GROUP BY ad_id`,
      args: period,
    }),
  ])

  // ---- funil por anuncio
  const funnel = new Map<string, { id: string; name: string; visitors: number; checkouts: number; sales: number; revenue: number }>()
  const entry = (id: string, name?: string | null) => {
    const row = funnel.get(id) ?? { id, name: name || id, visitors: 0, checkouts: 0, sales: 0, revenue: 0 }
    if (name && row.name === id) row.name = name
    funnel.set(id, row)
    return row
  }
  for (const r of typedRows<{ utm_content: string; visitors: number }>(visitRows)) {
    const ad = splitNameId(r.utm_content)
    if (ad.id) entry(ad.id, ad.name).visitors += n(r.visitors)
  }
  for (const r of typedRows<{ ad: string; checkouts: number }>(icRows)) {
    const ad = splitNameId(r.ad)
    if (ad.id) entry(ad.id, ad.name).checkouts += n(r.checkouts)
  }
  for (const r of typedRows<{ ad_id: string; sales: number; revenue: number }>(orderRows)) {
    const row = entry(String(r.ad_id))
    row.sales += n(r.sales)
    row.revenue += n(r.revenue)
  }
  const top = [...funnel.values()].sort((a, b) => b.sales - a.sales || b.visitors - a.visitors).slice(0, 50)
  const unnamed = top.filter((r) => r.name === r.id).map((r) => r.id)
  if (unnamed.length) {
    const names = await db.execute({
      sql: `SELECT object_id, name FROM ad_objects WHERE dashboard_id = ? AND level = 'ad' AND object_id IN (${unnamed.map(() => '?').join(',')})`,
      args: [dashboardId, ...unnamed],
    })
    for (const r of names.rows) funnel.get(String(r.object_id))!.name = String(r.name)
  }

  // ---- jornada: da primeira visita ate a compra
  const sales = await db.execute({
    sql: `SELECT o.id, o.visitor_id, o.created_at, o.net_cents, o.utm_campaign, o.utm_content,
                 (SELECT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.is_bump LIMIT 1) AS product
          FROM orders o WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ? AND o.status = 'paid' AND o.visitor_id IS NOT NULL
          ORDER BY o.created_at DESC LIMIT 50`,
    args: period,
  })
  const visitorIds = [...new Set(typedRows<SaleRow>(sales).map((r) => String(r.visitor_id)))]
  const touches: { rows: TouchRow[] } = visitorIds.length
    ? { rows: typedRows<TouchRow>(await db.execute({
        sql: `SELECT visitor_id, created_at, utm_source, utm_campaign, utm_content, referrer FROM visits
              WHERE dashboard_id = ? AND visitor_id IN (${visitorIds.map(() => '?').join(',')}) ORDER BY created_at`,
        args: [dashboardId, ...visitorIds],
      })) }
    : { rows: [] }
  const label = (v: TouchRow) => splitNameId(v.utm_content).name || splitNameId(v.utm_campaign).name || v.utm_source || 'Direto'
  const journeys = typedRows<SaleRow>(sales).map((o) => {
    const path = touches.rows.filter((t) => t.visitor_id === o.visitor_id && t.created_at <= o.created_at)
    return {
      id: o.id, product: o.product, createdAt: o.created_at, revenue: n(o.net_cents), visits: path.length,
      first: path[0] ? label(path[0]) : null,
      last: path.length ? label(path[path.length - 1]) : null,
      path: path.map(label).filter((name, i, all) => name !== all[i - 1]).slice(-6),
      hours: path[0] ? (Date.parse(o.created_at) - Date.parse(path[0].created_at)) / 36e5 : null,
    }
  })

  // ---- anuncios ativos sem parametros. url_tags NULL = a Meta nao informou, entao nao acusa.
  const checked = typedRows<AdTagRow>(ads).filter((a): a is AdTagRow & { url_tags: string } => a.url_tags !== null)
  const adIssues = checked
    .filter((a) => !/utm_content=[^&]*\{\{ad\.id\}\}/.test(a.url_tags))
    .map((a) => ({ id: a.id, name: a.name, account: a.account, problem: /utm_/.test(a.url_tags) ? 'UTMs sem o ID do anúncio' : 'Sem UTMs' }))

  // ---- diagnostico em linguagem de acao
  const cov = typedRows<{ source: string; total: number; campaign: number; ad: number; visitor: number }>(coverage).map((r) => ({ source: r.source, total: n(r.total), campaign: n(r.campaign), ad: n(r.ad), visitor: n(r.visitor) }))
  const v = typedRows<Partial<Record<'visits' | 'visitors' | 'fbp' | 'clicks' | 'fbc', number>>>(visitTotals)[0] || {}
  const px = typedRows<PixelHealthRow>(pixels)
  const issues: { level: 'bad' | 'warn'; text: string }[] = []
  if (!n(v.visits)) issues.push({ level: 'bad', text: 'Nenhuma visita recebida no período. Instale o script abaixo no <head> das páginas de venda.' })
  if (!px.length) issues.push({ level: 'bad', text: 'Nenhum pixel ativo. Cadastre o ID e o token em Ofertas para enviar eventos à Meta.' })
  for (const p of px) {
    if (!n(p.has_token)) issues.push({ level: 'bad', text: `Pixel "${p.name}" sem token da API de Conversões: nada é enviado pelo servidor.` })
    if (p.test_code) issues.push({ level: 'warn', text: `Pixel "${p.name}" está com código de teste. Remova-o quando terminar de testar.` })
  }
  if (adIssues.length) issues.push({ level: 'warn', text: `${adIssues.length} anúncio(s) ativo(s) sem os parâmetros corretos.` })
  for (const c of cov) {
    if (c.total >= 5 && c.ad / c.total < 0.7) issues.push({ level: 'warn', text: `${c.source}: só ${Math.round((c.ad / c.total) * 100)}% das vendas têm anúncio identificado.` })
  }
  if (n(v.visits) && px.length) {
    const seen = await db.execute({ sql: `SELECT DISTINCT landing_url FROM visits WHERE ${inPeriod} LIMIT 500`, args: period })
    const outside = typedRows<{ landing_url: string | null }>(seen).filter((r) => !px.some((p) => domainAllowed(p.allowed_domain, r.landing_url))).length
    if (outside) issues.push({ level: 'warn', text: `${outside} endereço(s) com visitas não estão nos domínios autorizados de nenhum pixel.` })
  }

  const pixelMap = new Map<string, { id: string; name: string; offer: string | null; hasToken: boolean }>()
  for (const p of px) {
    const pid = String(p.id)
    const prev = pixelMap.get(pid)
    pixelMap.set(pid, {
      id: pid,
      name: String(p.name),
      offer: p.offer ? String(p.offer) : null,
      hasToken: Boolean(prev?.hasToken || n(p.has_token)),
    })
  }

  return {
    coverage: cov,
    visits: { total: n(v.visits), visitors: n(v.visitors), withFbp: n(v.fbp), clicks: n(v.clicks), withFbc: n(v.fbc) },
    events: events.rows, queue: queue.rows, errors: errors.rows,
    pixels: [...pixelMap.values()],
    funnel: top, journeys, adIssues, adsChecked: checked.length, adsTotal: ads.rows.length, issues,
  }
}
