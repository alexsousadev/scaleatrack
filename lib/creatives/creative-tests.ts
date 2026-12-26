/**
 * Criativos em teste: campanhas que subiram ha poucos dias, com as metricas desde o dia em que subiram
 * e um veredito simples (metodo 1-3-1: mesmo criativo em 3 conjuntos, 2 dias de maturacao).
 */
import { db, initDb } from '../db'
import { typedRows } from '../db/query'
import { criteriaFor, getCriteria, type Criteria } from './creative-test-criteria'
import { buildRange } from '../metrics'
import { getOffers, offerResolver } from '../offers/offers'


type CampaignRow = { id: string; name: string; status: string | null; created_time: string | null; first_spend: string | null }
type AdRow = { id: string; name: string; adset_id: string | null; campaign_id: string | null; status: string | null }
type InsightRow = { ad_id: string; date: string; spend: number; impressions: number; clicks: number; views: number; checkouts: number }
type OrderRow = { ad_id: string | null; adset_id: string | null; campaign_id: string | null; created_at: string; net_cents: number; parent_id: string | null; status: string }

export type Verdict = 'maturando' | 'pausar' | 'observar' | 'promissor' | 'escalar'

const DAY = 864e5
const localDate = (ms: number, tz: number) => new Date(ms + tz * 3600e3).toISOString().slice(0, 10)
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY)

export async function creativeTests(dashboardId: string, tz: number, windowDays: number) {
  await initDb()
  const settings = await getCriteria(dashboardId)
  const today = localDate(Date.now(), tz)
  const oldest = localDate(Date.now() - windowDays * DAY, tz)

  const campaigns = typedRows<CampaignRow>(await db.execute({
    sql: `SELECT c.object_id AS id, c.name, c.effective_status AS status, c.created_time,
                 (SELECT MIN(i.date) FROM ad_insights i WHERE i.dashboard_id = c.dashboard_id AND i.campaign_id = c.object_id AND i.spend_cents > 0) AS first_spend
          FROM ad_objects c JOIN ad_accounts a ON a.dashboard_id = c.dashboard_id AND a.account_id = c.account_id AND a.enabled = 1
          WHERE c.dashboard_id = ? AND c.level = 'campaign'`,
    args: [dashboardId],
  }))

  // Dia em que subiu: a criacao na Meta; sem ela (antes do proximo sync), o primeiro dia com gasto.
  const recent = campaigns.flatMap((c) => {
    const start = c.created_time ? localDate(Date.parse(String(c.created_time).replace(/([+-]\d{2})(\d{2})$/, '$1:$2')), tz) : c.first_spend
    return start && start >= oldest && start <= today ? [{ ...c, start }] : []
  })
  if (!recent.length) return { today, criteria: settings.base, campaigns: [] }

  const ids = JSON.stringify(recent.map((c) => String(c.id)))
  const since = recent.reduce((m, c) => (c.start < m ? c.start : m), today)
  const [ads, insights, orders, resolver, offers] = await Promise.all([
    db.execute({ sql: `SELECT object_id AS id, name, adset_id, campaign_id, effective_status AS status FROM ad_objects WHERE dashboard_id = ? AND level = 'ad' AND campaign_id IN (SELECT value FROM json_each(?))`, args: [dashboardId, ids] }),
    db.execute({
      sql: `SELECT ad_id, date, spend_cents AS spend, impressions, link_clicks AS clicks, landing_page_views AS views, initiate_checkouts AS checkouts
            FROM ad_insights WHERE dashboard_id = ? AND date >= ? AND campaign_id IN (SELECT value FROM json_each(?))`,
      args: [dashboardId, since, ids],
    }),
    db.execute({
      sql: `SELECT ad_id, adset_id, campaign_id, created_at, net_cents, parent_id, status FROM orders
            WHERE dashboard_id = ? AND status IN ('paid', 'waiting_payment', 'refused') AND created_at >= ? AND campaign_id IN (SELECT value FROM json_each(?))`,
      args: [dashboardId, buildRange(since, since, tz).fromUtc, ids],
    }),
    offerResolver(dashboardId),
    getOffers(dashboardId, buildRange(localDate(Date.now() - 29 * DAY, tz), today, tz)),
  ])

  // Ticket medio de 30 dias por oferta: o teste tem poucas vendas para ter o proprio.
  const ticketOf = new Map([...offers.positive, ...offers.negative].filter((o) => o.sales > 0).map((o) => [o.name, o.revenue / o.sales]))
  const all = [...offers.positive, ...offers.negative].reduce((t, o) => ({ r: t.r + o.revenue, s: t.s + o.sales }), { r: 0, s: 0 })
  const fallbackTicket = all.s ? all.r / all.s : null

  const startOf = new Map(recent.map((c) => [String(c.id), c.start]))
  const adRows = typedRows<AdRow>(ads)
  const adById = new Map(adRows.map((a) => [String(a.id), a]))

  return {
    today,
    criteria: settings.base,
    campaigns: recent.sort((a, b) => (a.start < b.start ? 1 : -1)).map((c) => {
      const start = c.start
      const days = between(start, today)
      const offer = resolver.ofCampaign(String(c.id)) ?? null
      const rules = criteriaFor(settings, offer)
      const ticket = (offer && ticketOf.get(offer)) || fallbackTicket

      // Criativo = anuncios com o mesmo nome dentro da campanha (um em cada conjunto, no 1-3-1).
      const groups = new Map<string, { name: string; ads: AdRow[]; adsets: Set<string>; adsetsWithSale: Set<string>; spend: number; impressions: number; clicks: number; views: number; checkouts: number; sales: number; refused: number; pending: number; revenue: number; active: boolean }>()
      for (const a of adRows.filter((x) => String(x.campaign_id) === String(c.id))) {
        const g = groups.get(a.name) ?? { name: a.name, ads: [] as AdRow[], adsets: new Set<string>(), adsetsWithSale: new Set<string>(), spend: 0, impressions: 0, clicks: 0, views: 0, checkouts: 0, sales: 0, refused: 0, pending: 0, revenue: 0, active: false }
        g.ads.push(a); g.adsets.add(String(a.adset_id)); if (a.status === 'ACTIVE') g.active = true
        groups.set(a.name, g)
      }
      for (const i of typedRows<InsightRow>(insights)) {
        const a = adById.get(String(i.ad_id))
        if (!a || String(a.campaign_id) !== String(c.id) || i.date < start) continue
        const g = groups.get(a.name)!
        g.spend += Number(i.spend); g.impressions += Number(i.impressions); g.clicks += Number(i.clicks); g.views += Number(i.views); g.checkouts += Number(i.checkouts)
      }
      for (const o of typedRows<OrderRow>(orders)) {
        if (String(o.campaign_id) !== String(c.id)) continue
        const a = adById.get(String(o.ad_id))
        if (!a) continue
        const g = groups.get(a.name)!
        if (o.status === 'paid') {
          g.revenue += Number(o.net_cents)
          if (!o.parent_id) { g.sales++; g.adsetsWithSale.add(String(o.adset_id ?? a.adset_id)) }
        } else if (o.status === 'refused' && !o.parent_id) {
          g.refused++
        } else if (o.status === 'waiting_payment' && !o.parent_id) {
          g.pending++
        }
      }

      const creatives = [...groups.values()].map((g) => {
        const roas = g.spend > 0 ? g.revenue / g.spend : null
        const cpv = g.views > 0 ? g.spend / g.views : null
        const cpc = g.checkouts > 0 ? g.spend / g.checkouts : null
        const cpvShare = cpv != null && ticket ? cpv / ticket : null
        const checkoutShare = cpc != null && ticket ? cpc / ticket : null
        const { verdict, reason } = judge({ days, sales: g.sales, roas, adsetsWithSale: g.adsetsWithSale.size, cpvShare, checkoutShare, spend: g.spend, refused: g.refused, pending: g.pending }, rules)
        return {
          name: g.name, active: g.active, adIds: g.ads.map((a) => String(a.id)), adsets: g.adsets.size, adsetsWithSale: g.adsetsWithSale.size,
          spend: g.spend, revenue: g.revenue, sales: g.sales, refused: g.refused, pending: g.pending, roas, impressions: g.impressions,
          ctr: g.impressions ? g.clicks / g.impressions : null, cpc: g.clicks ? g.spend / g.clicks : null, cpv, cpvShare, costPerCheckout: cpc, checkoutShare, checkouts: g.checkouts,
          verdict, reason,
        }
      }).sort((a, b) => (b.roas ?? -1) - (a.roas ?? -1) || b.spend - a.spend)

      return { id: String(c.id), name: c.name, status: c.status, offer, start, days, ticket, criteria: rules, creatives }
    }).filter((c) => c.creatives.length),
  }
}

function judge(m: { days: number; sales: number; roas: number | null; adsetsWithSale: number; cpvShare: number | null; checkoutShare: number | null; spend: number; refused?: number; pending?: number }, RULES: Criteria): { verdict: Verdict; reason: string } {
  const pctText = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`
  const r2 = (v: number) => v.toFixed(2).replace('.', ',')
  const refused = m.refused ?? 0
  const pending = m.pending ?? 0
  const signal = [
    refused > 0 ? `${refused} ${refused === 1 ? 'recusada' : 'recusadas'}` : '',
    pending > 0 ? `${pending} ${pending === 1 ? 'pendente' : 'pendentes'}` : '',
  ].filter(Boolean).join(' e ')
  if (m.days < RULES.matureDays) {
    const left = RULES.matureDays - m.days
    return { verdict: 'maturando', reason: `Não mexa ainda: decide em ${left} dia${left > 1 ? 's' : ''}.${signal ? ` Teve ${signal} (indica interesse).` : ''}` }
  }
  if (m.sales === 0) {
    if (signal) {
      if (m.days <= RULES.matureDays + 1) {
        return { verdict: 'observar', reason: `Sem venda paga em ${m.days} dias, mas teve ${signal} (indica interesse): avalie antes de pausar.` }
      }
      return { verdict: 'pausar', reason: `Nenhuma venda paga em ${m.days} dias (teve ${signal}).` }
    }
    return { verdict: 'pausar', reason: m.spend > 0 ? `Nenhuma venda em ${m.days} dias.` : 'Não gastou nem vendeu.' }
  }
  const roas = m.roas ?? 0
  if (roas < RULES.pauseBelow) return { verdict: 'pausar', reason: `ROAS ${r2(roas)}, abaixo de ${r2(RULES.pauseBelow)}.${signal ? ` (teve ${signal})` : ''}` }
  if (roas < RULES.scaleAbove) return { verdict: 'observar', reason: `ROAS ${r2(roas)}: deixe mais 1 dia e confira de novo.` }
  const misses = [
    m.adsetsWithSale < 2 && `vendeu em só ${m.adsetsWithSale} conjunto`,
    m.cpvShare != null && m.cpvShare > RULES.cpvShare && `CPV ${pctText(m.cpvShare)} do ticket (meta ≤ ${pctText(RULES.cpvShare)})`,
    m.checkoutShare != null && m.checkoutShare > RULES.checkoutShare && `checkout ${pctText(m.checkoutShare)} do ticket (meta ≤ ${pctText(RULES.checkoutShare)})`,
  ].filter(Boolean)
  if (misses.length) return { verdict: 'promissor', reason: `ROAS ${r2(roas)}, mas ${misses.join('; ')}.` }
  return { verdict: 'escalar', reason: `ROAS ${r2(roas)}, vendeu em ${m.adsetsWithSale} conjuntos, CPV e checkout dentro da meta.` }
}
