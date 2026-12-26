import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { draftFromAd } from '@/lib/launch/launch-from-ad'
import { launchErrorResponse } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Cria um rascunho no Subir a partir de um anuncio que ja existe. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, adId } = await req.json()
    if (!dashboardId || !adId) return NextResponse.json({ error: 'Informe a operação e o anúncio.' }, { status: 400 })
    return NextResponse.json({ id: await draftFromAd(String(dashboardId), String(adId)) })
  } catch (e) {
    return launchErrorResponse(e)
  }
}
