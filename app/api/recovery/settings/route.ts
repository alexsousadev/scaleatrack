import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { emailReady, getRecovery, methodsSeen, recoveryByVariant, recoveryClicks, recoveryStats, saveRecovery } from '@/lib/recovery/recovery'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const settings = await getRecovery()
    const dashboardId = req.nextUrl.searchParams.get('dashboardId')
    return NextResponse.json({
      settings,
      hasApiKey: !!process.env.RESEND_API_KEY,
      ready: emailReady(settings),
      stats: dashboardId ? await recoveryStats(dashboardId) : null,
      variants: dashboardId ? await recoveryByVariant(dashboardId) : [],
      clicks: dashboardId ? await recoveryClicks(dashboardId) : {},
      methods: dashboardId ? await methodsSeen(dashboardId) : [],
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    return NextResponse.json({ settings: await saveRecovery(await req.json()) })
  } catch (e) {
    return errorResponse(e)
  }
}
