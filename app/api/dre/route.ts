import { NextResponse } from 'next/server'
import { getDre, getPartners, isMonth, savePartners, splitProfit } from '@/lib/dre'
import { readContext, bad } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, tzOffset } = await readContext(req)
  const month = req.nextUrl.searchParams.get('month')
  if (!isMonth(month)) return bad('Mês inválido (use AAAA-MM).')
  const [dre, settings] = await Promise.all([getDre(dashboardId, month, tzOffset), getPartners(dashboardId)])
  return NextResponse.json({ dre, settings, split: splitProfit(dre.profit, settings) })
})

export const PUT = route({ auth: 'panel', body: z.looseObject({}) }, async ({ req, body }) => {
  const { dashboardId } = await readContext(req)
  const saved = await savePartners(dashboardId, body)
  return typeof saved === 'string' ? bad(saved) : NextResponse.json({ settings: saved })
})
