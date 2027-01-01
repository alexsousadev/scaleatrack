import { NextResponse } from 'next/server'
import { campaignSpendWithNames } from '@/lib/repo/offers'
import { offerResolver } from '@/lib/offers/offers'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas que gastaram no periodo e nao pertencem a nenhuma oferta. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, currency } = await readContext(req)
  const [resolver, spend] = await Promise.all([
    offerResolver(dashboardId),
    campaignSpendWithNames(dashboardId, range.fromLocal, range.toLocal),
  ])
  return NextResponse.json({
    currency,
    campaigns: spend.filter((c) => !resolver.ofCampaign(String(c.id)))
      .map((c) => ({ id: String(c.id), name: c.name || String(c.id), account: c.account || '', active: c.status === 'ACTIVE', spend: Number(c.spend) })),
  })
})
