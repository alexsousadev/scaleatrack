import { NextResponse } from 'next/server'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { listWinners, migrateWinners } from '@/lib/launch/launch-migrate'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Campanhas com lucro nos ultimos 7 dias. */
export const GET = route({ auth: 'panel', onError: launchErrorResponse }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId) return NextResponse.json({ error: 'Informe a operação.' }, { status: 400 })
  return NextResponse.json({ winners: await listWinners(dashboardId) })
})

/** Cria os rascunhos na conta reserva. */
export const POST = route({ auth: 'panel', onError: launchErrorResponse, body: z.looseObject({ accountId: z.any().optional(), campaignIds: z.any().optional(), dashboardId: z.any().optional(), instagramId: z.any().optional(), pageId: z.any().optional(), pixelId: z.any().optional() }) }, async ({ body }) => {
  const b = body
  if (!b?.dashboardId || !Array.isArray(b.campaignIds)) return NextResponse.json({ error: 'Informe a operação e as campanhas.' }, { status: 400 })
  const results = await migrateWinners({
    dashboardId: String(b.dashboardId), campaignIds: b.campaignIds.map(String), accountId: String(b.accountId || ''),
    pageId: String(b.pageId || ''), instagramId: b.instagramId ? String(b.instagramId) : '', pixelId: String(b.pixelId || ''),
  })
  return NextResponse.json({ results })
})
