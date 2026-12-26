import { heatmap } from '@/lib/insights'
import { offerScope } from '@/lib/offers/offers'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Lucro por dia da semana e hora, no fuso da operação. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, filters } = await readContext(req)
  const offer = req.nextUrl.searchParams.get('offer')
  if (offer) Object.assign(filters, await offerScope(dashboardId, range, offer))
  return { cells: await heatmap(dashboardId, range, filters) }
})
