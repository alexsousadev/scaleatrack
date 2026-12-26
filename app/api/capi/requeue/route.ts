import { panelGuard } from '@/lib/auth/panel-auth'
import { after, NextRequest, NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { errorResponse } from '@/lib/request'
import { requeueFailed } from '@/lib/tracking/pixel-quality'
import { flushCapiQueue } from '@/lib/meta/capi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = String((await req.json().catch(() => null))?.dashboardId || '')
    if (!dashboardId || !(await dashboardExists(dashboardId))) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
    const requeued = await requeueFailed(dashboardId)
    if (requeued) after(() => flushCapiQueue(100).catch((e) => console.error('CAPI:', e?.message)))
    return NextResponse.json({ requeued })
  } catch (e) {
    return errorResponse(e)
  }
}
