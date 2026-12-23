import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { dailyTotal, normalizeLaunch } from '@/lib/launch'
import { listOffers } from '@/lib/offer-config'
import { NO_OFFER, offerResolver } from '@/lib/offers'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Orcamento diario por oferta: o que esta rodando agora e o que foi programado para comecar. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [resolver, offers, accounts, active, launches, dash] = await Promise.all([
      offerResolver(dashboardId),
      listOffers(dashboardId),
      db.execute({ sql: `SELECT account_id, name, currency FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta'`, args: [dashboardId] }),
      // CBO no orcamento da campanha, ABO nos conjuntos: soma os dois niveis ativos.
      db.execute({
        sql: `SELECT o.campaign_id, o.account_id, MAX(c.name) AS name, SUM(o.daily_budget_cents) AS cents
                FROM ad_objects o LEFT JOIN ad_objects c ON c.dashboard_id = o.dashboard_id AND c.level = 'campaign' AND c.object_id = o.campaign_id
               WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level IN ('campaign', 'adset')
                 AND o.effective_status = 'ACTIVE' AND o.daily_budget_cents > 0
               GROUP BY o.campaign_id, o.account_id`,
        args: [dashboardId],
      }),
      db.execute({ sql: `SELECT id, name, config, result FROM launches WHERE dashboard_id = ? AND status = 'done' ORDER BY updated_at DESC LIMIT 200`, args: [dashboardId] }),
      db.execute({ sql: `SELECT tz_offset FROM dashboards WHERE id = ?`, args: [dashboardId] }),
    ])
    const tz = Number((dash.rows[0] as any)?.tz_offset ?? -3)
    const now = new Date(Date.now() + tz * 3600 * 1000).toISOString().slice(0, 16)
    const acc = new Map((accounts.rows as any[]).map((a) => [String(a.account_id), { name: String(a.name || a.account_id), currency: String(a.currency || 'BRL') }]))

    const scheduled = (launches.rows as any[]).flatMap((r) => {
      const config = normalizeLaunch(JSON.parse(String(r.config)))
      const result = JSON.parse(String(r.result || '{}'))
      if (!result.active || !config.startAt || config.startAt <= now) return []
      return [{
        id: String(r.id), name: String(r.name), startAt: config.startAt, accountId: config.accountId,
        account: acc.get(config.accountId)?.name ?? 'Sem conta', currency: acc.get(config.accountId)?.currency ?? 'BRL',
        offer: offers.find((o) => o.id === config.offerId)?.name ?? NO_OFFER, cents: dailyTotal(config),
        campaignIds: Object.values(result.ids ?? {}).map(String),
      }]
    }).sort((a, b) => a.startAt.localeCompare(b.startAt))
    // Programada ja existe na Meta como ativa: nao contar como rodando.
    const future = new Set(scheduled.flatMap((s) => s.campaignIds))

    const running = (active.rows as any[]).filter((r) => !future.has(String(r.campaign_id))).map((r) => ({
      campaignId: String(r.campaign_id), name: String(r.name || r.campaign_id), accountId: String(r.account_id),
      account: acc.get(String(r.account_id))?.name ?? String(r.account_id), currency: acc.get(String(r.account_id))?.currency ?? 'BRL',
      offer: resolver.ofCampaign(String(r.campaign_id)) ?? NO_OFFER, cents: Number(r.cents) || 0,
    }))
    return NextResponse.json({ running, scheduled: scheduled.map(({ campaignIds, ...s }) => s), tzOffset: tz })
  } catch (e) {
    return errorResponse(e)
  }
}
