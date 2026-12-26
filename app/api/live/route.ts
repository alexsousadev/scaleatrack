import { NextResponse } from 'next/server'
import { liveNow } from '@/lib/live'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId } = await readContext(req)
  return NextResponse.json(await liveNow(dashboardId))
})
