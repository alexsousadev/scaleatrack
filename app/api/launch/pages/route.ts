import { NextResponse } from 'next/server'
import { deleteLaunchPage, getSavedLaunchPages, launchErrorResponse, saveLaunchPage } from '@/lib/launch/launch-meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel', onError: launchErrorResponse }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  return NextResponse.json({ pages: await getSavedLaunchPages(dashboardId) })
})

const onSaveError = (e: any) => e?.name === 'LaunchError' ? NextResponse.json({ error: e.message }, { status: 400 }) : launchErrorResponse(e)

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), name: z.any().optional() }), onError: onSaveError }, async ({ body }) => {
  const dashboardId = String(body.dashboardId || '').trim()
  if (!dashboardId) return NextResponse.json({ error: 'Operação ausente.' }, { status: 400 })
  const result = await saveLaunchPage(dashboardId, {
    id: String(body.id || ''),
    name: String(body.name || ''),
  })
  return NextResponse.json({ ok: true, ...result })
})

export const DELETE = route({ auth: 'panel', onError: launchErrorResponse }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!dashboardId || !id) return NextResponse.json({ error: 'Parâmetros ausentes.' }, { status: 400 })
  return NextResponse.json({ ok: true, pages: await deleteLaunchPage(dashboardId, id) })
})
