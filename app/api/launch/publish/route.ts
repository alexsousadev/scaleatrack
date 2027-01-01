import { NextResponse } from 'next/server'
import { launchErrorResponse, publishLaunch } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const POST = route({ auth: 'panel', onError: launchErrorResponse, body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), activate: z.any().optional(), checkOnly: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, activate, checkOnly } = body
  return NextResponse.json(await publishLaunch(String(dashboardId || ''), String(id || ''), activate === true, checkOnly === true))
})
