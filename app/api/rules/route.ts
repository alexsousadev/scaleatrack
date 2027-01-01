import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { deleteRule, setRuleFlag } from '@/lib/repo/rules'
import { listOffers, offerIds } from '@/lib/offers/offer-config'
import { listRules, maybeApplySchedulePauseNow, ruleOffers, saveRule } from '@/lib/rules/rules'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const [rules, offers] = await Promise.all([listRules(dashboardId), listOffers(dashboardId)])
  return NextResponse.json({
    offers: offers.map((o) => ({ id: o.id, name: o.name })),
    rules: rules.map((r) => {
      const found = ruleOffers(r.offerId).map((id) => offers.find((o) => offerIds(o).includes(id)))
      return { ...r, offerIds: [...new Set(found.flatMap((o) => (o ? [o.id] : [])))], offerNames: [...new Set(found.flatMap((o) => (o ? [o.name] : [])))], removed: found.filter((o) => !o).length }
    }),
  })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, ...rule } = body
  const r = await saveRule(String(dashboardId || ''), rule)
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})

/** Liga, desliga e troca entre simular e agir de verdade. */
export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), enabled: z.any().optional(), live: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, enabled, live } = body
  if (typeof enabled !== 'boolean' && typeof live !== 'boolean') return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
  await initDb()
  const field = typeof live === 'boolean' ? 'live' : 'enabled'
  const on = typeof live === 'boolean' ? live : enabled
  if (!(await setRuleFlag(field, !!on, String(dashboardId), String(id)))) return NextResponse.json({ error: 'Esta regra não existe mais.' }, { status: 404 })
  const immediate = on
    ? await maybeApplySchedulePauseNow(String(dashboardId), String(id)).catch((e) => ({ error: String(e?.message || 'Não foi possível aplicar agora.') }))
    : null
  return NextResponse.json({ ok: true, ...(immediate ? { immediate } : {}) })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  await initDb()
  await deleteRule(String(dashboardId), String(id))
  return NextResponse.json({ ok: true })
})
