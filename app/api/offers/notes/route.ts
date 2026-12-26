import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { addOfferNote, deleteOfferNote, getOfferNotes, notesPromptSection } from '@/lib/offers/offer-notes'
import { errorResponse } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** `from`/`to` opcionais; `text` e o trecho pronto para o prompt da IA. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const notes = await getOfferNotes(q.get('dashboardId') || '', q.get('offerId') || '', q.get('from') || undefined, q.get('to') || undefined)
  return NextResponse.json({ notes, text: notesPromptSection(notes) })
})

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, offerId, date, text } = await req.json()
    const r = await addOfferNote(String(dashboardId || ''), String(offerId || ''), String(date || ''), String(text || ''))
    return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id } = await req.json()
    await deleteOfferNote(String(dashboardId || ''), String(id || ''))
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
