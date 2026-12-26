import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { findOffer } from '@/lib/offers/offer-config'
import { offerDetail } from '@/lib/offers/offer-detail'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Resultado da oferta no periodo e o que foi enviado para a Meta. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, currency } = await readContext(req)
    const offer = await findOffer(dashboardId, req.nextUrl.searchParams.get('id'))
    if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
    return NextResponse.json({ currency, ...(await offerDetail(dashboardId, offer, range)) })
  } catch (e) {
    return errorResponse(e)
  }
}
