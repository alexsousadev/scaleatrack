import { NextResponse } from 'next/server'
import { creativeTests } from '@/lib/creatives/creative-tests'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Criativos das campanhas que subiram nos ultimos N dias, com metricas desde a subida e veredito. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, tzOffset, currency } = await readContext(req)
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get('dias')) || 7, 2), 30)
  return NextResponse.json({ currency, days, ...(await creativeTests(dashboardId, tzOffset, days)) })
})
