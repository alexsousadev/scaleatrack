import { db, initDb } from '../db'
import { typedRows } from '../db/query'
import { landingKey } from '../tracking/attribution'
import type { Filters, Range } from '../metrics'
import { listOffers, offerOfProduct, withMerged } from './offer-config'

const n = (v: unknown) => Number(v || 0)
type HistoryRow = { campaign_id: string; product: string; total: number }
type LandingRow = { campaign_id: string; landing: string }
type ScopeOrderRow = { id: string; campaign_id: string | null; product: string | null }
type SpendRow = { campaign_id: string; account_id: string | null; spend: number }
type OfferOrderRow = { id: string; status: string; campaign_id: string | null; created_at: string; net_cents: number; cost: number; parent_id: string | null; product: string | null; own_product: string | null }
type CampaignAccountRow = { object_id: string; account_id: string }
type LiveCampaignRow = { object_id: string; account_id: string; name: string }

export const NO_OFFER = 'Sem oferta identificada'

type Votes = Map<string, Map<string, number>>
const vote = (votes: Votes, key: string, name: string, weight: number) => {
  const row = votes.get(key) ?? new Map<string, number>()
  row.set(name, (row.get(name) ?? 0) + weight)
  votes.set(key, row)
}
const winner = (row?: Map<string, number>) => (row ? [...row].sort((a, b) => b[1] - a[1])[0]?.[0] : undefined)

/**
 * Descobre a oferta de cada campanha e de cada venda. Vinculo feito a mao vale mais que tudo;
 * depois, a pagina de vendas e os produtos cadastrados.
 * No resto, a Meta informa gasto por campanha, nao por produto, entao cada campanha
 * e ligada a oferta que ela mais vendeu no historico. Campanha sem venda herda a oferta das
 * outras campanhas com a mesma pagina de destino; sem isso, cai em "Sem oferta identificada".
 */
export async function offerResolver(dashboardId: string) {
  await initDb()
  const [registered, history, landingRows, manual, campaigns] = await Promise.all([
    listOffers(dashboardId),
    db.execute({
      sql: `SELECT o.campaign_id, i.product_name AS product, COUNT(*) AS total
            FROM orders o JOIN order_items i ON i.order_id = o.id
            WHERE o.dashboard_id = ? AND o.campaign_id IS NOT NULL AND i.is_bump = 0
            GROUP BY o.campaign_id, i.product_name`,
      args: [dashboardId],
    }),
    db.execute({
      sql: `SELECT DISTINCT campaign_id, landing FROM ad_objects
            WHERE dashboard_id = ? AND level = 'ad' AND campaign_id IS NOT NULL AND landing <> ''`,
      args: [dashboardId],
    }),
    db.execute({ sql: `SELECT object_id, offer_id FROM offer_links WHERE dashboard_id = ?`, args: [dashboardId] }),
    db.execute({ sql: `SELECT object_id, account_id FROM ad_objects WHERE dashboard_id = ? AND level = 'campaign'`, args: [dashboardId] }),
  ])

  const names = new Map(registered.flatMap((o) => withMerged(o).map((m) => [m.id, o.name] as const)))
  const ofProduct = (product?: string | null) => offerOfProduct(registered, product)?.name
  const byPage = new Map(registered.flatMap((o) => withMerged(o).flatMap((m) => { const key = landingKey(m.pageUrl); return key ? [[key, o.name] as const] : [] })))
  const links = new Map(typedRows<{ object_id: string; offer_id: string }>(manual).map((r) => [String(r.object_id), names.get(String(r.offer_id))]))
  const accountOf = new Map(typedRows<CampaignAccountRow>(campaigns).map((r) => [String(r.object_id), String(r.account_id)]))

  const byCampaign: Votes = new Map()
  for (const r of typedRows<HistoryRow>(history)) vote(byCampaign, r.campaign_id, ofProduct(r.product) ?? r.product, n(r.total))
  const byLanding: Votes = new Map()
  const landings = new Map<string, string[]>()
  for (const r of typedRows<LandingRow>(landingRows)) {
    landings.set(r.campaign_id, [...(landings.get(r.campaign_id) ?? []), r.landing])
    for (const [offer, total] of byCampaign.get(r.campaign_id) ?? []) vote(byLanding, r.landing, offer, total)
  }
  const first = <T>(list: string[], pick: (v: string) => T | undefined) => { for (const v of list) { const r = pick(v); if (r) return r } return undefined }

  const linked = (campaignId?: string | null) => (campaignId ? links.get(campaignId) ?? links.get(accountOf.get(campaignId) ?? '') : undefined)
  const ofCampaign = (campaignId?: string | null): string | undefined => {
    if (!campaignId) return undefined
    const pages = landings.get(campaignId) ?? []
    return linked(campaignId) ?? first(pages, (p) => byPage.get(p)) ?? winner(byCampaign.get(campaignId)) ?? first(pages, (p) => winner(byLanding.get(p)))
  }
  // Order bump conta na oferta da campanha que trouxe a pessoa, junto do gasto que o gerou.
  const ofOrder = (product?: string | null, campaignId?: string | null): string =>
    linked(campaignId) ?? ofProduct(product) ?? ofCampaign(campaignId) ?? (product || NO_OFFER)
  const idOf = (name: string) => registered.find((o) => o.name === name)?.id ?? null
  const isPaused = (name: string) => registered.find((o) => o.name === name)?.status === 'paused'
  const stageOf = (name: string) => { const o = registered.find((x) => x.name === name); return { stage: o?.stage ?? null, stageSince: o?.stageSince ?? null } }
  return { ofCampaign, ofOrder, linked, idOf, isPaused, stageOf }
}

/** Order bump vale para a oferta do pedido principal. */
const MAIN_PRODUCT = `(SELECT product_name FROM order_items i WHERE i.order_id = COALESCE(orders.parent_id, orders.id) ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product`

/** Pedidos e campanhas de uma oferta, para recortar qualquer metrica. */
export async function offerScope(dashboardId: string, range: Range, name: string): Promise<Pick<Filters, 'orderIds' | 'campaignIds'>> {
  const resolver = await offerResolver(dashboardId)
  const [orders, campaigns] = await Promise.all([
    db.execute({ sql: `SELECT id, campaign_id, ${MAIN_PRODUCT} FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ?`, args: [dashboardId, range.fromUtc, range.toUtc] }),
    db.execute({
      sql: `SELECT object_id AS id FROM ad_objects WHERE dashboard_id = ? AND level = 'campaign'
            UNION SELECT DISTINCT campaign_id FROM ad_insights WHERE dashboard_id = ? AND campaign_id IS NOT NULL`,
      args: [dashboardId, dashboardId],
    }),
  ])
  return {
    orderIds: typedRows<ScopeOrderRow>(orders).filter((o) => resolver.ofOrder(o.product, o.campaign_id) === name).map((o) => String(o.id)),
    campaignIds: typedRows<{ id: string }>(campaigns).map((c) => String(c.id)).filter((id) => (resolver.ofCampaign(id) ?? NO_OFFER) === name),
  }
}

/** Lucro por oferta no periodo. */
export async function getOffers(dashboardId: string, range: Range, filters: Filters = {}) {
  await initDb()
  const accounts = filters.adAccountIds ?? []
  const accountSql = accounts.length ? ` AND account_id IN (${accounts.map(() => '?').join(',')})` : ''
  const [resolver, spend, orders, active, accountsList] = await Promise.all([
    offerResolver(dashboardId),
    db.execute({
      sql: `SELECT campaign_id, MAX(account_id) AS account_id, SUM(spend_cents) AS spend FROM ad_insights
            WHERE dashboard_id = ? AND date BETWEEN ? AND ?${accountSql} GROUP BY campaign_id HAVING SUM(spend_cents) > 0`,
      args: [dashboardId, range.fromLocal, range.toLocal, ...accounts],
    }),
    db.execute({
      sql: `SELECT id, status, campaign_id, created_at, net_cents, cost_cents + tax_cents AS cost, parent_id, ${MAIN_PRODUCT},
                   (SELECT product_name FROM order_items i WHERE i.order_id = orders.id ORDER BY i.is_bump LIMIT 1) AS own_product
            FROM orders WHERE dashboard_id = ? AND created_at BETWEEN ? AND ? AND status IN ('paid', 'waiting_payment', 'refused')${accountSql}
            ORDER BY created_at DESC`,
      args: [dashboardId, range.fromUtc, range.toUtc, ...accounts],
    }),
    db.execute({
      sql: `SELECT o.object_id, o.account_id
            FROM ad_objects o
            JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id
            WHERE o.dashboard_id = ? AND o.level = 'campaign' AND o.effective_status = 'ACTIVE' AND a.enabled = 1
              AND (
                NOT EXISTS (SELECT 1 FROM ad_objects x WHERE x.dashboard_id = o.dashboard_id AND x.campaign_id = o.object_id AND x.level = 'ad')
                OR EXISTS (SELECT 1 FROM ad_objects x WHERE x.dashboard_id = o.dashboard_id AND x.campaign_id = o.object_id AND x.level = 'ad' AND x.effective_status = 'ACTIVE')
              )`,
      args: [dashboardId],
    }),
    db.execute({
      sql: `SELECT account_id, name FROM ad_accounts WHERE dashboard_id = ?`,
      args: [dashboardId],
    }),
  ])

  const accountNames = new Map(typedRows<{ account_id: string; name: string | null }>(accountsList).map((a) => [String(a.account_id), String(a.name || a.account_id)]))
  const offers = new Map<string, { id: string | null; name: string; revenue: number; spend: number; cost: number; sales: number; pending: number; refused: number; refusedRevenue: number; campaigns: number; active: boolean; activeCampaigns: number; paused: boolean; stage: string | null; stageSince: string | null; accountSet: Set<string> }>()
  const entry = (name: string) => {
    const row = offers.get(name) ?? { id: resolver.idOf(name), name, revenue: 0, spend: 0, cost: 0, sales: 0, pending: 0, refused: 0, refusedRevenue: 0, campaigns: 0, active: false, activeCampaigns: 0, paused: resolver.isPaused(name), ...resolver.stageOf(name), accountSet: new Set<string>() }
    offers.set(name, row)
    return row
  }
  const activeMap = new Map(typedRows<CampaignAccountRow>(active).map((r) => [String(r.object_id), String(r.account_id)]))
  for (const r of typedRows<SpendRow>(spend)) {
    const row = entry(resolver.ofCampaign(r.campaign_id) ?? NO_OFFER)
    row.spend += n(r.spend)
    row.campaigns++
    const accId = r.account_id ? String(r.account_id) : activeMap.get(String(r.campaign_id))
    const accName = accId ? accountNames.get(accId) : undefined
    if (accName) row.accountSet.add(accName)
    if (row.name === NO_OFFER && activeMap.has(String(r.campaign_id))) {
      row.active = true
      row.activeCampaigns++
    }
  }
  for (const [campId, accId] of activeMap) {
    const offerName = resolver.ofCampaign(campId)
    if (!offerName) continue
    const row = offers.get(offerName)
    if (!row) continue
    const accName = accountNames.get(accId)
    if (accName) row.accountSet.add(accName)
    if (row.name !== NO_OFFER) {
      row.active = true
      row.activeCampaigns++
    }
  }
  const sales: { pending: boolean; id: string; product: string | null; bump: boolean; offer: string; createdAt: string; revenue: number }[] = []
  for (const r of typedRows<OfferOrderRow>(orders)) {
    const offer = resolver.ofOrder(r.product, r.campaign_id)
    if (r.status === 'refused') {
      const row = entry(offer)
      row.refusedRevenue += n(r.net_cents)
      if (!r.parent_id) row.refused++
      continue
    }
    const pending = r.status !== 'paid'
    // Pendente so aparece na lista: nao e dinheiro recebido.
    if (!pending) {
      const row = entry(offer)
      row.revenue += n(r.net_cents)
      row.cost += n(r.cost)
      if (!r.parent_id) row.sales++
    }
    sales.push({ pending, id: r.id, product: r.own_product, bump: !!r.parent_id, offer, createdAt: r.created_at, revenue: n(r.net_cents) })
  }
  for (const s of sales) {
    if (!s.pending || s.bump) continue
    const existing = offers.get(s.offer)
    if (existing) existing.pending++
  }

  const rows = [...offers.values()].map(({ accountSet, ...r }) => ({
    ...r,
    accounts: [...accountSet].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    profit: r.revenue - r.spend - r.cost,
    roas: r.spend > 0 ? r.revenue / r.spend : null,
  }))
  return {
    positive: rows.filter((r) => r.profit >= 0).sort((a, b) => b.profit - a.profit),
    negative: rows.filter((r) => r.profit < 0).sort((a, b) => a.profit - b.profit),
    latest: sales.slice(0, 8),
  }
}

export type LiveAccount = { campaigns: number; offers: string[]; groups: { offer: string | null; campaigns: { id: string; name: string }[] }[] }

/** Contas com campanha ativa agora e as campanhas de cada oferta. Sem oferta fica por ultimo. */
export async function liveAccounts(dashboardId: string): Promise<Record<string, LiveAccount>> {
  const [resolver, live] = await Promise.all([
    offerResolver(dashboardId),
    db.execute({ sql: `SELECT object_id, account_id, name FROM ad_objects WHERE dashboard_id = ? AND level = 'campaign' AND effective_status = 'ACTIVE' ORDER BY name`, args: [dashboardId] }),
  ])
  const out: Record<string, LiveAccount> = {}
  for (const c of typedRows<LiveCampaignRow>(live)) {
    const row = (out[String(c.account_id)] ??= { campaigns: 0, offers: [], groups: [] })
    row.campaigns++
    const offer = resolver.ofCampaign(String(c.object_id)) ?? null
    let group = row.groups.find((g) => g.offer === offer)
    if (!group) row.groups.push((group = { offer, campaigns: [] }))
    group.campaigns.push({ id: String(c.object_id), name: String(c.name) })
  }
  for (const row of Object.values(out)) {
    row.groups.sort((a, b) => Number(!a.offer) - Number(!b.offer) || b.campaigns.length - a.campaigns.length)
    row.offers = row.groups.flatMap((g) => (g.offer ? [g.offer] : []))
  }
  return out
}
