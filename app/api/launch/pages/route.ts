import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { deleteLaunchPage, getSavedLaunchPages, launchErrorResponse, saveLaunchPage } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    return NextResponse.json({ pages: await getSavedLaunchPages(dashboardId) })
  } catch (e) {
    return launchErrorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json()
    const dashboardId = String(body?.dashboardId || '').trim()
    if (!dashboardId) return NextResponse.json({ error: 'Operação ausente.' }, { status: 400 })
    const result = await saveLaunchPage(dashboardId, {
      id: String(body?.id || ''),
      name: String(body?.name || ''),
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e: any) {
    if (e?.name === 'LaunchError') return NextResponse.json({ error: e.message }, { status: 400 })
    return launchErrorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    const id = req.nextUrl.searchParams.get('id') || ''
    if (!dashboardId || !id) return NextResponse.json({ error: 'Parâmetros ausentes.' }, { status: 400 })
    return NextResponse.json({ ok: true, pages: await deleteLaunchPage(dashboardId, id) })
  } catch (e) {
    return launchErrorResponse(e)
  }
}
