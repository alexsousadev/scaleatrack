import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { findOffer } from '@/lib/offers/offer-config'
import { cleanRef } from '@/lib/offers/offer-refs'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const MAX_PER_OFFER = 300

const shape = (r: any) => ({ id: String(r.id), kind: String(r.kind), url: r.url ? String(r.url) : null, body: String(r.body), tags: JSON.parse(String(r.tags || '[]')) as string[], createdAt: String(r.created_at) })

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const dashboardId = q.get('dashboardId') || '', offerId = q.get('offerId') || ''
    await initDb()
    const r = await db.execute({ sql: `SELECT * FROM offer_refs WHERE dashboard_id = ? AND offer_id = ? ORDER BY created_at DESC`, args: [dashboardId, offerId] })
    return NextResponse.json({ refs: r.rows.map(shape) })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json().catch(() => null)
    const clean = cleanRef(b)
    if (typeof clean === 'string') return bad(clean)
    await initDb()
    const offer = await findOffer(String(b?.dashboardId ?? ''), String(b?.offerId ?? ''))
    if (!offer) return bad('Oferta não encontrada.', 404)
    const count = await db.execute({ sql: `SELECT COUNT(*) AS c FROM offer_refs WHERE dashboard_id = ? AND offer_id = ?`, args: [b.dashboardId, offer.id] })
    if (Number((count.rows[0] as any).c) >= MAX_PER_OFFER) return bad('Limite de referências desta oferta atingido.')
    const id = newId()
    await db.execute({
      sql: `INSERT INTO offer_refs (id, dashboard_id, offer_id, kind, url, body, tags, created_at) VALUES (?,?,?,?,?,?,?,?)`,
      args: [id, b.dashboardId, offer.id, clean.kind, clean.url, clean.body, JSON.stringify(clean.tags), new Date().toISOString()],
    })
    return NextResponse.json({ id })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json().catch(() => null)
    const clean = cleanRef(b)
    if (typeof clean === 'string') return bad(clean)
    await initDb()
    const r = await db.execute({
      sql: `UPDATE offer_refs SET kind = ?, url = ?, body = ?, tags = ? WHERE id = ? AND dashboard_id = ?`,
      args: [clean.kind, clean.url, clean.body, JSON.stringify(clean.tags), String(b?.id ?? ''), String(b?.dashboardId ?? '')],
    })
    return r.rowsAffected ? NextResponse.json({ ok: true }) : bad('Referência não encontrada.', 404)
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json().catch(() => null)
    await initDb()
    await db.execute({ sql: `DELETE FROM offer_refs WHERE id = ? AND dashboard_id = ?`, args: [String(b?.id ?? ''), String(b?.dashboardId ?? '')] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
