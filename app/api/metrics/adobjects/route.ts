import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { assistedSales } from '@/lib/audience'
import { getAdObjects } from '@/lib/metrics'
import { offerScope } from '@/lib/offers/offers'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const VALID_LEVELS = new Set(['account', 'campaign', 'adset', 'ad'])

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const rawLevel = req.nextUrl.searchParams.get('level') || 'campaign'
    if (!VALID_LEVELS.has(rawLevel)) return NextResponse.json({ error: 'Nível inválido.' }, { status: 400 })
    const level = rawLevel as 'account' | 'campaign' | 'adset' | 'ad'
    const { dashboardId, range, filters, currency } = await readContext(req)
    const parentId = req.nextUrl.searchParams.get('parentId')
    const offer = req.nextUrl.searchParams.get('offer')
    if (offer) Object.assign(filters, await offerScope(dashboardId, range, offer))
    const [results, assisted] = await Promise.all([
      getAdObjects(dashboardId, level, range, filters, parentId),
      level === 'account' ? new Map<string, number>() : assistedSales(dashboardId, range, level),
    ])
    return NextResponse.json({ currency, level, parentId, results: results.map((r) => ({ ...r, assisted: assisted.get(r.id) ?? 0 })) })
  } catch (e) {
    return errorResponse(e)
  }
}
