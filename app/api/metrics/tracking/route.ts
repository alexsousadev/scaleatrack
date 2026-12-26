import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { dashboardExists, db, initDb } from '@/lib/db'
import { cleanTrackingDomain } from '@/lib/tracking/first-party'
import { errorResponse, readContext } from '@/lib/request'
import { getTracking } from '@/lib/tracking/tracking'
import { urlParamsTemplate } from '@/lib/tracking/utm'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range } = await readContext(req)
    await initDb()
    const [data, domainRow] = await Promise.all([
      getTracking(dashboardId, range),
      db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [`tracking_domain:${dashboardId}`] }),
    ])
    const trackingDomain = String((domainRow.rows[0] as any)?.value || '')
    return NextResponse.json({ ...data, trackingDomain, urlTemplate: urlParamsTemplate('meta') })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json()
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
  } catch (e) {
    return errorResponse(e)
  }
}
