import { NextResponse } from 'next/server'
import { route, z } from '@/lib/http/route'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const Body = z.looseObject({ dashboardId: z.any().optional(), days: z.any().optional(), accountId: z.any().optional() }).optional()

export const POST = route(
  { auth: 'panel', body: Body, onError: () => NextResponse.json({ error: 'Não foi possível sincronizar as contas. Tente novamente.' }, { status: 500 }) },
  async ({ body: input }) => {
    const body: any = input ?? {}
    if (typeof body.dashboardId !== 'string' || !body.dashboardId.trim()) {
      return NextResponse.json({ error: 'Dashboard obrigatório.' }, { status: 400 })
    }
    return NextResponse.json(await syncEnabledMetaAccounts(Number(body.days || 7), body.dashboardId, typeof body.accountId === 'string' ? body.accountId : undefined, { discover: true, mode: 'heavy' }))
  },
)
