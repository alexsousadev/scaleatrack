import { NextRequest, NextResponse } from 'next/server'
import { launchErrorResponse, setAdStatus } from '@/lib/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Liga ou desliga na Meta uma campanha, um conjunto ou um anuncio. */
export async function POST(req: NextRequest) {
  try {
    const { dashboardId, id, on } = await req.json()
    if (typeof on !== 'boolean') return NextResponse.json({ error: 'Status inválido.' }, { status: 400 })
    return NextResponse.json(await setAdStatus(String(dashboardId || ''), String(id || ''), on))
  } catch (e) {
    return launchErrorResponse(e)
  }
}
