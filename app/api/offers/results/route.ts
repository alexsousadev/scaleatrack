import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getOffers } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Resultado de cada oferta cadastrada que se moveu no periodo. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, currency } = await readContext(req)
    const { positive, negative } = await getOffers(dashboardId, range)
    const rows = [...positive, ...negative].filter((o) => o.id)
    return NextResponse.json({ currency, results: Object.fromEntries(rows.map((o) => [o.id, o])) })
  } catch (e) {
    return errorResponse(e)
  }
}
