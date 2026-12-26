import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { ruleRunHistory } from '@/lib/repo/rules'
import { offerResolver } from '@/lib/offers/offers'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PAGE = 50

/** Historico das regras: o que cada uma fez e em qual conta, campanha e conjunto. `id`: so de uma regra; `before`: pagina seguinte. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const dashboardId = q.get('dashboardId') || ''
  const before = Number(q.get('before')) || 0
  await initDb()
  const [r, resolver] = await Promise.all([ruleRunHistory(dashboardId, { ruleId: q.get('id'), result: q.get('result'), before, limit: PAGE + 1 }), offerResolver(dashboardId)])
  return NextResponse.json({
    more: r.length > PAGE,
    runs: r.slice(0, PAGE).map(({ campaign_id, ...h }) => ({ ...h, offer: resolver.ofCampaign(campaign_id) ?? null })),
  })
})
