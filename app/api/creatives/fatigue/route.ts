import { NextResponse } from 'next/server'
import { getFatigue } from '@/lib/creatives/fatigue'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, tzOffset } = await readContext(req)
  return NextResponse.json({ fatigue: await getFatigue(dashboardId, tzOffset) })
})
