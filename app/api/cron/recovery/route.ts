import { NextResponse } from 'next/server'
import { runRecovery } from '@/lib/recovery/recovery'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Chamado a cada ~15 min pelo agendador (Hostinger ou cron-job.org) com "Authorization: Bearer CRON_SECRET". */
export const GET = route({ auth: 'cron' }, async ({ req }) => {
  return NextResponse.json(await runRecovery(req.nextUrl.origin))
})
