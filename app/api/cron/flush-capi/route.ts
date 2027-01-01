import { NextResponse } from 'next/server'
import { flushCapiQueue } from '@/lib/meta/capi'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const GET = route({ auth: 'cron' }, async () => {
  return NextResponse.json(await flushCapiQueue(200))
})
