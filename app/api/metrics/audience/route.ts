import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { audienceInsights } from '@/lib/audience'
import { findOffer } from '@/lib/offers/offer-config'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Dispositivo, parcelamento, Pix por hora e tempo ate a compra. Com ?offer= vale so para a oferta. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range, tzOffset } = await readContext(req)
    const id = req.nextUrl.searchParams.get('offer')
    const offer = id ? await findOffer(dashboardId, id) : null
    if (id && !offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
    return NextResponse.json(await audienceInsights(dashboardId, range, tzOffset, offer))
  } catch (e) {
    return errorResponse(e)
  }
}
