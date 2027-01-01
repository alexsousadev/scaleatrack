import { NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { connectAccount, createAutomation, deleteAutomation, disconnectAccount, getDirects, toggleAutomation } from '@/lib/directs/directs'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const fail = (error: string) => NextResponse.json({ error }, { status: 400 })

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  return {
    ...(await getDirects(dashboardId)),
    configured: Boolean(process.env.IG_APP_SECRET && process.env.IG_WEBHOOK_VERIFY_TOKEN),
  }
})

const body = z.looseObject({
  dashboardId: z.string(),
  action: z.enum(['connect', 'disconnect', 'create', 'toggle', 'delete']),
  token: z.string().optional(),
  id: z.number().optional(),
  automation: z.any().optional(),
})

export const POST = route({ auth: 'panel', body }, async ({ body: b }) => {
  const { dashboardId } = b
  if (!(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  if (b.action === 'connect') {
    const token = (b.token || '').trim()
    if (!token) return fail('Cole o token.')
    try { await connectAccount(dashboardId, token) } catch (e) { return fail((e as Error).message) }
  } else if (b.action === 'disconnect') await disconnectAccount(dashboardId)
  else if (b.action === 'create') {
    const error = await createAutomation(dashboardId, b.automation)
    if (error) return fail(error)
  } else if (b.action === 'toggle') await toggleAutomation(dashboardId, Number(b.id))
  else await deleteAutomation(dashboardId, Number(b.id))
  return { ok: true }
})
