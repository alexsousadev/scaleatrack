import { NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { accountsOf } from '@/lib/directs/directs'
import { baseUrl } from '@/lib/directs/oauth'
import { route, z } from '@/lib/http/route'
import { cancelJob, createJob, listJobs, processDue, retryJob, scheduleJob } from '@/lib/reels/reels'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const fail = (error: string) => NextResponse.json({ error }, { status: 400 })

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  const [jobs, accounts] = await Promise.all([listJobs(dashboardId), accountsOf(dashboardId)])
  return { jobs, accounts: accounts.map((a) => ({ profileId: a.profile_id, username: a.username })) }
})

const body = z.looseObject({ dashboardId: z.string(), action: z.enum(['create', 'schedule', 'cancel', 'retry']), id: z.string().optional() })

export const POST = route({ auth: 'panel', body }, async ({ req, body: b }) => {
  if (!(await dashboardExists(b.dashboardId))) return fail('Operação inválida.')
  const id = b.id || ''
  try {
    if (b.action === 'create') return { id: await createJob(b.dashboardId, b) }
    if (b.action === 'cancel') await cancelJob(b.dashboardId, id)
    else {
      // O navegador manda o dominio publico; atras do proxy o servidor pode enxergar outro.
      const origin = baseUrl(req.headers.get('origin') || req.nextUrl.origin)
      if (b.action === 'schedule') await scheduleJob(b.dashboardId, id, origin)
      else await retryJob(b.dashboardId, id, origin)
      // Se a hora ja chegou, publica agora, sem prender o navegador esperando a Meta.
      void processDue(origin, id).catch((e) => console.error('reels', e.message))
    }
    return { ok: true }
  } catch (e) {
    return fail((e as Error).message)
  }
})
