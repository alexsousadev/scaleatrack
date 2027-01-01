import { NextResponse } from 'next/server'
import { createPixel, launchErrorResponse } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const POST = route({ auth: 'panel', onError: launchErrorResponse, body: z.looseObject({ dashboardId: z.any().optional(), accountId: z.any().optional(), name: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, accountId, name } = body
  return NextResponse.json(await createPixel(String(dashboardId || ''), String(accountId || ''), String(name || '')))
})
