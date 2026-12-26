import { NextResponse } from 'next/server'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'
import { getSettings, sendDueSummaries } from '@/lib/notifications/notifications'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Atualiza o gasto antes, senao o lucro do resumo sai maior que o real. */
export const GET = route({ auth: 'cron' }, async () => {
  if (!(await getSettings()).summaryHours.length) return NextResponse.json({ summaries: 0 })
  await syncEnabledMetaAccounts(1, undefined, undefined, { mode: 'light' }).catch((e) => console.warn('Resumo, sync:', e?.message))
  return NextResponse.json(await sendDueSummaries())
})
