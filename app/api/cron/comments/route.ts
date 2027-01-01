import { NextRequest, NextResponse } from 'next/server'
import { requireCronSecret } from '@/lib/cron-auth'
import { runComments } from '@/lib/comments'
import { refreshIgTokens } from '@/lib/directs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const unauthorized = requireCronSecret(req)
  if (unauthorized) return unauthorized
  // Este cron roda no agendador do GitHub: evita o token do Instagram vencer parado.
  await refreshIgTokens().catch((e) => console.error('Token do Instagram:', e?.message))
  return NextResponse.json(await runComments())
}
