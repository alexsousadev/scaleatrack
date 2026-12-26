import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { activeDailyBudgets, doneLaunches, metaAccountCurrencies } from '@/lib/repo/budget'
import { dashboardTzOffset } from '@/lib/repo/dashboards'
import { dailyTotal, normalizeLaunch } from '@/lib/launch/launch'
import { listOffers } from '@/lib/offers/offer-config'
import { NO_OFFER, offerResolver } from '@/lib/offers/offers'
import { converter } from '@/lib/fx'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Orcamento diario por oferta: o que esta rodando agora e o que foi programado para comecar. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [resolver, offers, accounts, active, launches, dash] = await Promise.all([
    offerResolver(dashboardId),
    listOffers(dashboardId),
    metaAccountCurrencies(dashboardId),
    activeDailyBudgets(dashboardId),
    doneLaunches(dashboardId),
    dashboardTzOffset(dashboardId),
  ])
  const tz = dash
  const now = new Date(Date.now() + tz * 3600 * 1000).toISOString().slice(0, 16)
  const acc = new Map(accounts.map((a) => [String(a.account_id), { name: String(a.name || a.account_id), currency: String(a.currency || 'BRL') }]))

  const scheduled = launches.flatMap((r) => {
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

  const running = active.filter((r) => !future.has(String(r.campaign_id))).map((r) => ({
    campaignId: String(r.campaign_id), name: String(r.name || r.campaign_id), accountId: String(r.account_id),
    account: acc.get(String(r.account_id))?.name ?? String(r.account_id), currency: acc.get(String(r.account_id))?.currency ?? 'BRL',
    offer: resolver.ofCampaign(String(r.campaign_id)) ?? NO_OFFER, cents: Number(r.cents) || 0,
  }))
  // Tudo em real, com a cotacao de hoje; o valor original segue junto para mostrar entre parenteses.
  const today = now.slice(0, 10)
  const rates = new Map<string, ((amount: number, date: string) => number) | null>()
  for (const cur of new Set([...running, ...scheduled].map((x) => x.currency))) {
    rates.set(cur, await converter(cur, 'BRL', today, today).catch(() => null))
  }
  const brl = <T extends { currency: string; cents: number }>(x: T) => {
    const fn = rates.get(x.currency)
    return { ...x, brlCents: fn ? Math.round(fn(x.cents, today)) : null }
  }
  return NextResponse.json({ running: running.map(brl), scheduled: scheduled.map(({ campaignIds, ...s }) => brl(s)), tzOffset: tz })
})
