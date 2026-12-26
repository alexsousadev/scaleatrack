import { NextResponse } from 'next/server'
import { addOfferNote, deleteOfferNote, getOfferNotes, notesPromptSection } from '@/lib/offers/offer-notes'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** `from`/`to` opcionais; `text` e o trecho pronto para o prompt da IA. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const notes = await getOfferNotes(q.get('dashboardId') || '', q.get('offerId') || '', q.get('from') || undefined, q.get('to') || undefined)
  return NextResponse.json({ notes, text: notesPromptSection(notes) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), offerId: z.any().optional(), date: z.any().optional(), text: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, offerId, date, text } = body
  const r = await addOfferNote(String(dashboardId || ''), String(offerId || ''), String(date || ''), String(text || ''))
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  await deleteOfferNote(String(dashboardId || ''), String(id || ''))
  return NextResponse.json({ ok: true })
})
