import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { deleteLaunchPage, getSavedLaunchPages, launchErrorResponse, saveLaunchPage } from '@/lib/launch/launch-meta'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel', onError: launchErrorResponse }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  return NextResponse.json({ pages: await getSavedLaunchPages(dashboardId) })
})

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

export const DELETE = route({ auth: 'panel', onError: launchErrorResponse }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!dashboardId || !id) return NextResponse.json({ error: 'Parâmetros ausentes.' }, { status: 400 })
  return NextResponse.json({ ok: true, pages: await deleteLaunchPage(dashboardId, id) })
})
