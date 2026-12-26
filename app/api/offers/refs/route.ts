import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { countOfferRefs, deleteOfferRef, insertOfferRef, listOfferRefs, updateOfferRef } from '@/lib/repo/offers'
import { findOffer } from '@/lib/offers/offer-config'
import type { OfferRefRecord } from '@/lib/repo/offers'
import { cleanRef } from '@/lib/offers/offer-refs'
import { route, z } from '@/lib/http/route'

import { bad } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_PER_OFFER = 300

const shape = (r: OfferRefRecord) => ({ id: String(r.id), kind: String(r.kind), url: r.url ? String(r.url) : null, body: String(r.body), tags: JSON.parse(String(r.tags || '[]')) as string[], createdAt: String(r.created_at) })

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const dashboardId = q.get('dashboardId') || '', offerId = q.get('offerId') || ''
  await initDb()
  return NextResponse.json({ refs: (await listOfferRefs(dashboardId, offerId)).map(shape) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), offerId: z.any().optional() }) }, async ({ body }) => {
  const b = body
  const clean = cleanRef(b)
  if (typeof clean === 'string') return bad(clean)
  await initDb()
  const offer = await findOffer(String(b?.dashboardId ?? ''), String(b?.offerId ?? ''))
  if (!offer) return bad('Oferta não encontrada.', 404)
  if ((await countOfferRefs(b.dashboardId, offer.id)) >= MAX_PER_OFFER) return bad('Limite de referências desta oferta atingido.')
  const id = newId()
  await insertOfferRef(id, b.dashboardId, offer.id, clean)
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const b = body
  const clean = cleanRef(b)
  if (typeof clean === 'string') return bad(clean)
  await initDb()
  const changed = await updateOfferRef(String(b?.id ?? ''), String(b?.dashboardId ?? ''), clean)
  return changed ? NextResponse.json({ ok: true }) : bad('Referência não encontrada.', 404)
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const b = body
  await initDb()
  await deleteOfferRef(String(b?.id ?? ''), String(b?.dashboardId ?? ''))
  return NextResponse.json({ ok: true })
})
