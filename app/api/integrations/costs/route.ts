import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { applyProductCostToOrders, listProductCosts, orderedProductNames, upsertProductCost } from '@/lib/repo/integrations'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const costs = await listProductCosts(dashboardId)
  const products = await orderedProductNames(dashboardId)
  return NextResponse.json({ costs, products: products.map((p) => p.product_name) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), productName: z.any().optional(), costCents: z.any().optional(), taxPercent: z.any().optional(), applyToExisting: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, productName, costCents, taxPercent, applyToExisting } = body
  await initDb()
  const cost = Math.round(costCents || 0), tax = Number(taxPercent || 0)
  await upsertProductCost(dashboardId, productName, cost, tax)

  if (applyToExisting) await applyProductCostToOrders(dashboardId, productName, cost, tax)
  return NextResponse.json({ ok: true })
})
