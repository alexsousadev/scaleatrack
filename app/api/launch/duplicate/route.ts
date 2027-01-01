import { NextResponse } from 'next/server'
import { duplicateLaunchDrafts } from '@/lib/launch/launch-drafts'
import { launchErrorResponse } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = route({ auth: 'panel', onError: launchErrorResponse, body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), count: z.any().optional(), nameBase: z.any().optional(), keepStartAt: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, count, nameBase, keepStartAt } = body
  const { created } = await duplicateLaunchDrafts(String(dashboardId || ''), String(id || ''), {
    count: count !== undefined ? Number(count) : undefined,
    nameBase: typeof nameBase === 'string' ? nameBase : undefined,
    keepStartAt: keepStartAt === true,
  })
  return NextResponse.json({ created: created.map(({ id: itemId, name }) => ({ id: itemId, name })) })
})
