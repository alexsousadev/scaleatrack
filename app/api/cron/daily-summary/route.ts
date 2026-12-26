import { NextRequest, NextResponse } from 'next/server'
import { requireCronSecret } from '@/lib/auth/cron-auth'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'
import { getSettings, sendDueSummaries } from '@/lib/notifications/notifications'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Atualiza o gasto antes, senao o lucro do resumo sai maior que o real. */
export async function GET(req: NextRequest) {
  const unauthorized = requireCronSecret(req)
  if (unauthorized) return unauthorized

  if (!(await getSettings()).summaryHours.length) return NextResponse.json({ summaries: 0 })
  await syncEnabledMetaAccounts(1).catch((e) => console.warn('Resumo, sync:', e?.message))
  return NextResponse.json(await sendDueSummaries())
}
