import { NextResponse } from 'next/server'
import { getCriteria, saveCriteria } from '@/lib/creatives/creative-test-criteria'
import { readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Criterios do teste 1-3-1 desta operacao (base e, se houver, por oferta). */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId } = await readContext(req)
  return NextResponse.json(await getCriteria(dashboardId))
})

export const PUT = route({ auth: 'panel', body: z.looseObject({}) }, async ({ req, body }) => {
  const { dashboardId } = await readContext(req)
  return NextResponse.json(await saveCriteria(dashboardId, body))
})
