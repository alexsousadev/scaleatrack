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
 *   ?mode=heavy forca o sync completo (arquivados, criativos, gasto por hora e por pais); o diario/6h em 6h ja o faz sozinho.
 */
export const GET = route({ auth: 'cron' }, async ({ req }) => {
  // Fila antes do sync: se a Meta demorar, as novas tentativas ja sairam.
  const capi = await flushCapiQueue(100).catch((e: any) => ({ error: e?.message || 'falha' }))
  const sync = await syncEnabledMetaAccounts(Number(req.nextUrl.searchParams.get('days') || 3), undefined, undefined, { mode: req.nextUrl.searchParams.get('mode') === 'heavy' ? 'heavy' : 'standard' })
  return NextResponse.json({ ...sync, capi })
})
