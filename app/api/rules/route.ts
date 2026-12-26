import { NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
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

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any() }) }, async ({ body }) => {
  const { dashboardId, ...rule } = body
  const r = await saveRule(String(dashboardId || ''), rule)
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})

/** Liga, desliga e troca entre simular e agir de verdade. */
export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any(), id: z.any(), enabled: z.any(), live: z.any() }) }, async ({ body }) => {
  const { dashboardId, id, enabled, live } = body
  if (typeof enabled !== 'boolean' && typeof live !== 'boolean') return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
  await initDb()
  const field = typeof live === 'boolean' ? 'live' : 'enabled'
  const on = typeof live === 'boolean' ? live : enabled
  // Recomeca a contagem: por tempo, confere ja; com horario fixo, espera o proximo horario.
  const r = await db.execute({
    sql: `UPDATE rules SET ${field} = ?, last_run_at = NULL, last_result = NULL, started_at = ? WHERE id = ? AND dashboard_id = ?`,
    args: [on ? 1 : 0, new Date().toISOString(), String(id), String(dashboardId)],
  })
  if (!r.rowsAffected) return NextResponse.json({ error: 'Esta regra não existe mais.' }, { status: 404 })
  const immediate = on
    ? await maybeApplySchedulePauseNow(String(dashboardId), String(id)).catch((e) => ({ error: String(e?.message || 'Não foi possível aplicar agora.') }))
    : null
  return NextResponse.json({ ok: true, ...(immediate ? { immediate } : {}) })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any(), id: z.any() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  await initDb()
  await db.execute({ sql: `UPDATE rule_runs SET rule_name = (SELECT name FROM rules WHERE id = ?1) WHERE rule_id = ?1 AND rule_name IS NULL AND dashboard_id = ?2`, args: [String(id), String(dashboardId)] })
  // O historico fica: e por ele que outra regra sabe o que pode reativar.
  await db.execute({ sql: `DELETE FROM rules WHERE id = ? AND dashboard_id = ?`, args: [String(id), String(dashboardId)] })
  return NextResponse.json({ ok: true })
})
