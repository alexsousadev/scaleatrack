import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { db, initDb } from '@/lib/db'
import { calendarFor } from '@/lib/offers/opportunity-calendar'
import { isDay } from '@/lib/expenses'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fail = (error: string, status = 400) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } })

function clean(b: any) {
  const title = String(b?.title ?? '').trim().slice(0, 140)
  if (!title) throw fail('Informe o nome da data ou oportunidade.')
  const date = String(b?.date ?? '')
  if (!isDay(date)) throw fail('Data inválida (use AAAA-MM-DD).')
  const endDate = b?.endDate ? String(b.endDate) : null
  if (endDate && (!isDay(endDate) || endDate < date)) throw fail('Data final inválida.')
  const lead = Math.round(Number(b?.lead ?? 15))
  if (!Number.isFinite(lead) || lead < 0 || lead > 180) throw fail('Antecedência deve ficar entre 0 e 180 dias.')
  const note = String(b?.note ?? '').trim().slice(0, 1000) || null
  return { title, date, endDate, lead, note }
}

async function dashboardExists(id: string) {
  const d = await db.execute({ sql: `SELECT id FROM dashboards WHERE id = ?`, args: [id] })
  if (!d.rows.length) throw fail('Operação não encontrada.', 404)
}

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const dashboardId = q.get('dashboardId') || ''
    if (!dashboardId) return fail('dashboardId ausente')
    await initDb()
    let year = Number(q.get('year'))
    if (!year) {
      const d = await db.execute({ sql: `SELECT tz_offset FROM dashboards WHERE id = ?`, args: [dashboardId] })
      const tz = Number((d.rows[0] as any)?.tz_offset ?? -3)
      year = new Date(Date.now() + tz * 3600 * 1000).getUTCFullYear()
    }
    // Evento entra se intersecta o ano: comeca ate 31/12 e termina (ou e, sem fim) a partir de 01/01.
    const r = await db.execute({
      sql: `SELECT id, title, date, end_date, lead_days, note FROM calendar_events
            WHERE dashboard_id = ? AND date <= ? AND COALESCE(end_date, date) >= ? ORDER BY date`,
      args: [dashboardId, `${year}-12-31`, `${year}-01-01`],
    })
    const custom = (r.rows as any[]).map((e) => ({ id: e.id, title: e.title, date: e.date, endDate: e.end_date, lead: Number(e.lead_days), note: e.note, kind: 'custom' }))
    const items = [...calendarFor(year), ...custom].sort((a, b) => a.date.localeCompare(b.date))
    return NextResponse.json({ year, items })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => null)
    const c = clean(body)
    await initDb()
    await dashboardExists(String(body?.dashboardId ?? ''))
    const id = randomUUID()
    await db.execute({
      sql: `INSERT INTO calendar_events (id, dashboard_id, title, date, end_date, lead_days, note) VALUES (?,?,?,?,?,?,?)`,
      args: [id, body.dashboardId, c.title, c.date, c.endDate, c.lead, c.note],
    })
    return NextResponse.json({ id })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => null)
    const c = clean(body)
    await initDb()
    const r = await db.execute({
      sql: `UPDATE calendar_events SET title = ?, date = ?, end_date = ?, lead_days = ?, note = ? WHERE id = ? AND dashboard_id = ?`,
      args: [c.title, c.date, c.endDate, c.lead, c.note, String(body?.id ?? ''), String(body?.dashboardId ?? '')],
    })
    if (!r.rowsAffected) return fail('Data não encontrada.', 404)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => null)
    await initDb()
    await db.execute({ sql: `DELETE FROM calendar_events WHERE id = ? AND dashboard_id = ?`, args: [String(body?.id ?? ''), String(body?.dashboardId ?? '')] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
