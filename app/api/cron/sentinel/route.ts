import { NextResponse } from 'next/server'
import { runSentinel } from '@/lib/sentinel'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = route({ auth: 'cron' }, async () => {
  return NextResponse.json(await runSentinel())
})
