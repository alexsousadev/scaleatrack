import { NextResponse } from 'next/server'
import { runComments } from '@/lib/comments/comments'
import { refreshIgTokens } from '@/lib/directs/directs'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const GET = route({ auth: 'cron' }, async () => {
  // Este cron roda no agendador do GitHub: evita o token do Instagram vencer parado.
  await refreshIgTokens().catch((e) => console.error('Token do Instagram:', e?.message))
  return NextResponse.json(await runComments())
})
