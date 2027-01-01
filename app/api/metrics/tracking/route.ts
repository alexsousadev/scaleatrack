import { NextResponse } from 'next/server'
import { dashboardExists, initDb } from '@/lib/db'
import { saveTrackingDomain, trackingDomain } from '@/lib/repo/settings'
import { cleanTrackingDomain } from '@/lib/tracking/first-party'
import { readContext } from '@/lib/request'
import { getTracking } from '@/lib/tracking/tracking'
import { urlParamsTemplate } from '@/lib/tracking/utm'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range } = await readContext(req)
  await initDb()
  const [data, domain] = await Promise.all([getTracking(dashboardId, range), trackingDomain(dashboardId)])
  return NextResponse.json({ ...data, trackingDomain: domain, urlTemplate: urlParamsTemplate('meta') })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), trackingDomain: z.any().optional() }) }, async ({ body }) => {
  const dashboardId = String(body?.dashboardId || '').trim()
  if (!dashboardId || !(await dashboardExists(dashboardId))) {
    return NextResponse.json({ error: 'Operação inválida.' }, { status: 400 })
  }
  const { value, error } = cleanTrackingDomain(body?.trackingDomain)
  if (error) return NextResponse.json({ error }, { status: 400 })
  await saveTrackingDomain(dashboardId, value || null)
  return NextResponse.json({ ok: true, trackingDomain: value || '' })
})
