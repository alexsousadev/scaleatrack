import { NextResponse } from 'next/server'
import { dashboardExists, db, initDb } from '@/lib/db'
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
  const [data, domainRow] = await Promise.all([
    getTracking(dashboardId, range),
    db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [`tracking_domain:${dashboardId}`] }),
  ])
  const trackingDomain = String((domainRow.rows[0] as any)?.value || '')
  return NextResponse.json({ ...data, trackingDomain, urlTemplate: urlParamsTemplate('meta') })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any(), trackingDomain: z.any() }) }, async ({ body }) => {
  const dashboardId = String(body?.dashboardId || '').trim()
  if (!dashboardId || !(await dashboardExists(dashboardId))) {
    return NextResponse.json({ error: 'Operação inválida.' }, { status: 400 })
  }
  const { value, error } = cleanTrackingDomain(body?.trackingDomain)
  if (error) return NextResponse.json({ error }, { status: 400 })
  const key = `tracking_domain:${dashboardId}`
  if (!value) {
    await db.execute({ sql: `DELETE FROM settings WHERE key = ?`, args: [key] })
  } else {
    await db.execute({ sql: `INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, args: [key, value] })
  }
  return NextResponse.json({ ok: true, trackingDomain: value || '' })
})
