import { NextResponse } from 'next/server'
import { launchErrorResponse, launchOptions } from '@/lib/launch/launch-meta'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = route({ auth: 'panel', onError: launchErrorResponse }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  return NextResponse.json(await launchOptions(q.get('dashboardId') || '', q.get('accountId') || ''))
})
