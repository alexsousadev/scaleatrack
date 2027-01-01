import { NextRequest, NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { connectAccount, createAutomation, deleteAutomation, disconnectAccount, getDirects, toggleAutomation } from '@/lib/directs'
import { panelGuard } from '@/lib/panel-auth'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const fail = (error: string) => NextResponse.json({ error }, { status: 400 })

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
    return NextResponse.json({
      ...(await getDirects(dashboardId)),
      configured: Boolean(process.env.IG_APP_SECRET && process.env.IG_WEBHOOK_VERIFY_TOKEN),
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    const dashboardId = String(b?.dashboardId || '')
    if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
    if (b.action === 'connect') {
      const token = String(b.token || '').trim()
      if (!token) return fail('Cole o token.')
      try { await connectAccount(dashboardId, token) } catch (e) { return fail((e as Error).message) }
    } else if (b.action === 'disconnect') await disconnectAccount(dashboardId)
    else if (b.action === 'create') {
      const error = await createAutomation(dashboardId, b.automation)
      if (error) return fail(error)
    } else if (b.action === 'toggle') await toggleAutomation(dashboardId, Number(b.id))
    else if (b.action === 'delete') await deleteAutomation(dashboardId, Number(b.id))
    else return fail('Ação desconhecida.')
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
