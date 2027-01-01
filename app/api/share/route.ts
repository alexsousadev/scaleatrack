import { NextResponse } from 'next/server'
import { createShare, listShares, revokeShare } from '@/lib/auth/share-links'
import { parseBase } from '@/lib/orders/integration-url'
import { readContext } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId } = await readContext(req)
  return NextResponse.json({ links: await listShares(dashboardId) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({}) }, async ({ req, body }) => {
  const { dashboardId } = await readContext(req)
  const made = await createShare(dashboardId, body)
  if (typeof made === 'string') return NextResponse.json({ error: made }, { status: 400 })
  return NextResponse.json({ ...made, url: `${parseBase(process.env.APP_URL)?.origin || req.nextUrl.origin}/compartilhado/${made.token}` })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ id: z.any().optional() }) }, async ({ req, body }) => {
  const { dashboardId } = await readContext(req)
  return (await revokeShare(dashboardId, String(body?.id ?? ''))) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Link não encontrado.' }, { status: 404 })
})
