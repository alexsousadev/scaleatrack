import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { orderProductNames } from '@/lib/repo/offers'
import { listOffers, withMerged } from '@/lib/offers/offer-config'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Nomes de ofertas, produtos e paginas que o olho do cabecalho borra. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [offers, products] = await Promise.all([
    listOffers(dashboardId),
    orderProductNames(dashboardId),
  ])
  const names = offers.flatMap((o) => withMerged(o).flatMap((m) => [m.name, ...m.products, m.pageUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')]))
  return NextResponse.json({ names: [...new Set([...names, ...products.map((p) => String(p.name))])].filter(Boolean) })
})
