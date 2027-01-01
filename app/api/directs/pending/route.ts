import { NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { listMissed, sendMissed } from '@/lib/directs/directs'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const fail = (error: string) => NextResponse.json({ error }, { status: 400 })

/** Comentarios com a palavra-chave que ainda nao receberam o direct. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId || !(await dashboardExists(dashboardId))) return fail('Operação inválida.')
  try { return { comments: await listMissed(dashboardId, req.nextUrl.searchParams.get('profileId') || '') } }
  catch (e) { return fail((e as Error).message) }
})

const body = z.looseObject({ dashboardId: z.string(), profileId: z.string(), commentId: z.string(), mediaId: z.string() })

export const POST = route({ auth: 'panel', body }, async ({ body: b }) => {
  if (!(await dashboardExists(b.dashboardId))) return fail('Operação inválida.')
  try { await sendMissed(b.dashboardId, b.profileId, b.commentId, b.mediaId) } catch (e) { return fail((e as Error).message) }
  return { ok: true }
})
