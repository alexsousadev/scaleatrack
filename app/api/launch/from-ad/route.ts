import { NextResponse } from 'next/server'
import { draftFromAd } from '@/lib/launch/launch-from-ad'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Cria um rascunho no Subir a partir de um anuncio que ja existe. */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), adId: z.any().optional() }), onError: launchErrorResponse }, async ({ body }) => {
  if (!body.dashboardId || !body.adId) return NextResponse.json({ error: 'Informe a operação e o anúncio.' }, { status: 400 })
  return { id: await draftFromAd(String(body.dashboardId), String(body.adId)) }
})
