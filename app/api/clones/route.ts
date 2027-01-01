import { NextResponse } from 'next/server'
import { dismissClone, listClones } from '@/lib/clones'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId) return NextResponse.json({ error: 'dashboardId ausente' }, { status: 400 })
  return NextResponse.json({ clones: await listClones(dashboardId) })
})

/** Limpa um dominio da lista (ex.: um dominio seu que faltou liberar). */
export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const dashboardId = q.get('dashboardId') || '', domain = q.get('domain') || ''
  if (!dashboardId || !domain) return NextResponse.json({ error: 'Informe a operação e o domínio.' }, { status: 400 })
  await dismissClone(dashboardId, domain)
  return NextResponse.json({ ok: true })
})
