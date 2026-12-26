import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getCriteria, saveCriteria } from '@/lib/creatives/creative-test-criteria'
import { errorResponse, readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Criterios do teste 1-3-1 desta operacao (base e, se houver, por oferta). */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId } = await readContext(req)
  return NextResponse.json(await getCriteria(dashboardId))
})

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    return NextResponse.json(await saveCriteria(dashboardId, await req.json().catch(() => null)))
  } catch (e) {
    return errorResponse(e)
  }
}
