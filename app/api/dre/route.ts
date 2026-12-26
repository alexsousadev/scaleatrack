import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getDre, getPartners, isMonth, savePartners, splitProfit } from '@/lib/dre'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string) => NextResponse.json({ error }, { status: 400 })

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, tzOffset } = await readContext(req)
    const month = req.nextUrl.searchParams.get('month')
    if (!isMonth(month)) return bad('Mês inválido (use AAAA-MM).')
    const [dre, settings] = await Promise.all([getDre(dashboardId, month, tzOffset), getPartners(dashboardId)])
    return NextResponse.json({ dre, settings, split: splitProfit(dre.profit, settings) })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    const saved = await savePartners(dashboardId, await req.json().catch(() => null))
    return typeof saved === 'string' ? bad(saved) : NextResponse.json({ settings: saved })
  } catch (e) {
    return errorResponse(e)
  }
}
