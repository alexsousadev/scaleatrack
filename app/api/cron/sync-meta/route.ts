import { NextResponse } from 'next/server'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'
import { flushCapiQueue } from '@/lib/meta/capi'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Sincroniza gasto da Meta pra todas as contas habilitadas.
 * Reprocessa os ultimos N dias porque a Meta ainda mexe no gasto retroativo.
 *
 *   GET /api/cron/sync-meta?days=7   (header: x-cron-secret)
 */
export const GET = route({ auth: 'cron' }, async ({ req }) => {
  // Fila antes do sync: se a Meta demorar, as novas tentativas ja sairam.
  const capi = await flushCapiQueue(100).catch((e: any) => ({ error: e?.message || 'falha' }))
  const sync = await syncEnabledMetaAccounts(Number(req.nextUrl.searchParams.get('days') || 3))
  return NextResponse.json({ ...sync, capi })
})
