import { after, NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { requeueFailed } from '@/lib/tracking/pixel-quality'
import { flushCapiQueue } from '@/lib/meta/capi'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }).optional() }, async ({ body }) => {
  const dashboardId = String(body?.dashboardId || '')
  if (!dashboardId || !(await dashboardExists(dashboardId))) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
  const requeued = await requeueFailed(dashboardId)
  if (requeued) after(() => flushCapiQueue(100).catch((e) => console.error('CAPI:', e?.message)))
  return { requeued }
})
