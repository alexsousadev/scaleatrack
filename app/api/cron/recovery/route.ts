import { NextRequest, NextResponse } from 'next/server'
import { requireCronSecret } from '@/lib/auth/cron-auth'
import { runRecovery } from '@/lib/recovery/recovery'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Chamado a cada ~15 min pelo agendador (Hostinger ou cron-job.org) com "Authorization: Bearer CRON_SECRET". */
export async function GET(req: NextRequest) {
  const unauthorized = requireCronSecret(req)
  if (unauthorized) return unauthorized
  return NextResponse.json(await runRecovery(req.nextUrl.origin))
}
