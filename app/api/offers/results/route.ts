import { NextResponse } from 'next/server'
import { getOffers } from '@/lib/offers/offers'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Resultado de cada oferta cadastrada que se moveu no periodo. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, currency } = await readContext(req)
  const { positive, negative } = await getOffers(dashboardId, range)
  const rows = [...positive, ...negative].filter((o) => o.id)
  return NextResponse.json({ currency, results: Object.fromEntries(rows.map((o) => [o.id, o])) })
})
