import { NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { deleteAutomation, disconnectAccount, getDirects, saveAutomation, toggleAutomation } from '@/lib/directs/directs'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const fail = (error: string) => NextResponse.json({ error }, { status: 400 })

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  return {
    ...(await getDirects(dashboardId, req.nextUrl.searchParams.get('profileId') || '')),
    configured: Boolean(process.env.IG_APP_SECRET && process.env.IG_WEBHOOK_VERIFY_TOKEN),
  }
})

const body = z.looseObject({
  dashboardId: z.string(),
  action: z.enum(['disconnect', 'create', 'update', 'toggle', 'delete']),
  profileId: z.string().optional(),
  id: z.number().optional(),
  automation: z.any().optional(),
})

export const POST = route({ auth: 'panel', body }, async ({ body: b }) => {
  const { dashboardId } = b
  if (!(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  if (b.action === 'disconnect') await disconnectAccount(dashboardId, b.profileId || '')
  else if (b.action === 'create' || b.action === 'update') {
    const error = await saveAutomation(dashboardId, b.automation, b.action === 'update' ? Number(b.id) : undefined)
    if (error) return fail(error)
  } else if (b.action === 'toggle') await toggleAutomation(dashboardId, Number(b.id))
  else await deleteAutomation(dashboardId, Number(b.id))
  return { ok: true }
})
