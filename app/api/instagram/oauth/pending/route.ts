import { NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { clearPending, importPending, listPending } from '@/lib/directs/directs'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const fail = (error: string) => NextResponse.json({ error }, { status: 400 })

/** Contas liberadas na ultima autorizacao, esperando voce escolher. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  return { accounts: await listPending(dashboardId) }
})

/** Importa as marcadas; com a lista vazia, descarta a autorizacao. */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.string(), ids: z.array(z.string()) }) }, async ({ body }) => {
  if (!(await dashboardExists(body.dashboardId))) return fail('Operação inválida.')
  if (!body.ids.length) { await clearPending(body.dashboardId); return { done: [], failed: [] } }
  try { return await importPending(body.dashboardId, body.ids) } catch (e) { return fail((e as Error).message) }
})
