import { NextResponse } from 'next/server'
import { dashboardExists, initDb } from '@/lib/db'
import { listOrders, orderFacets } from '@/lib/repo/orders'
import { createManualOrder, type ManualOrderInput } from '@/lib/orders/manual-order'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, currency } = await readContext(req)
  await initDb()
  const status = req.nextUrl.searchParams.get('status')
  const origin = req.nextUrl.searchParams.get('origin')
  const product = req.nextUrl.searchParams.get('product')
  const platform = req.nextUrl.searchParams.get('platform')
  const campaign = req.nextUrl.searchParams.get('campaign')
  const rawLimit = Number(req.nextUrl.searchParams.get('limit'))
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 500) : 100

  const search = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 100)
  const ordersQuery = listOrders(dashboardId, range.fromUtc, range.toUtc, { status, origin, platform, campaign, product, search, limit })
  const facetsQuery = orderFacets(dashboardId, range.fromUtc, range.toUtc)
  const [r, facets, resolver] = await Promise.all([ordersQuery, facetsQuery, offerResolver(dashboardId)])
  const options = { products: [] as string[], platforms: [] as string[], campaigns: [] as string[], origins: [] as string[] }
  for (const f of facets) {
    if (!f.value) continue
    if (f.kind === 'product') options.products.push(String(f.value))
    if (f.kind === 'platform') options.platforms.push(String(f.value))
    if (f.kind === 'campaign') options.campaigns.push(String(f.value))
    if (f.kind === 'origin') options.origins.push(String(f.value))
  }

  return NextResponse.json({ currency, orders: r.map((o) => {
    const name = resolver.ofOrder(o.main_product, o.campaign_id)
    // So oferta cadastrada conta; sem ela, a tela oferece vincular.
    return { ...o, offer: resolver.idOf(name) ? name : null }
  }), options })
})

const onOrderError = (e: unknown) => {
  const msg = e instanceof Error ? e.message : ''
  return /Informe |valor maior|não pertence à campanha/.test(msg) ? NextResponse.json({ error: msg }, { status: 400 }) : errorResponse(e)
}

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }), onError: onOrderError }, async ({ body }) => {
  const dashboardId = String(body.dashboardId || '').trim()
  if (!dashboardId || !(await dashboardExists(dashboardId))) {
    return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
  }
  return NextResponse.json(await createManualOrder(dashboardId, body as unknown as ManualOrderInput))
})
