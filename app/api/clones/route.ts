import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { dismissClone, listClones } from '@/lib/clones'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    if (!dashboardId) return NextResponse.json({ error: 'dashboardId ausente' }, { status: 400 })
    return NextResponse.json({ clones: await listClones(dashboardId) })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Limpa um dominio da lista (ex.: um dominio seu que faltou liberar). */
export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const dashboardId = q.get('dashboardId') || '', domain = q.get('domain') || ''
    if (!dashboardId || !domain) return NextResponse.json({ error: 'Informe a operação e o domínio.' }, { status: 400 })
    await dismissClone(dashboardId, domain)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
