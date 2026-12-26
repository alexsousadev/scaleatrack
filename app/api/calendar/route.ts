import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { initDb } from '@/lib/db'
import { dashboardRowExists, dashboardTzOffset } from '@/lib/repo/dashboards'
import { calendarEventsInYear, deleteCalendarEvent, insertCalendarEvent, updateCalendarEvent } from '@/lib/repo/finance'
import { calendarFor } from '@/lib/offers/opportunity-calendar'
import { isDay } from '@/lib/expenses'
import { route, z } from '@/lib/http/route'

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
  if (!(await dashboardRowExists(id))) throw fail('Operação não encontrada.', 404)
}

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const dashboardId = q.get('dashboardId') || ''
  if (!dashboardId) return fail('dashboardId ausente')
  await initDb()
  let year = Number(q.get('year'))
  if (!year) {
    const tz = await dashboardTzOffset(dashboardId)
    year = new Date(Date.now() + tz * 3600 * 1000).getUTCFullYear()
  }
  const custom = (await calendarEventsInYear(dashboardId, year)).map((e) => ({ id: e.id, title: e.title, date: e.date, endDate: e.end_date, lead: Number(e.lead_days), note: e.note, kind: 'custom' }))
  const items = [...calendarFor(year), ...custom].sort((a, b) => a.date.localeCompare(b.date))
  return NextResponse.json({ year, items })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }) }, async ({ body }) => {
  const c = clean(body)
  await initDb()
  await dashboardExists(String(body?.dashboardId ?? ''))
  const id = randomUUID()
  await insertCalendarEvent(id, body.dashboardId, c)
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const c = clean(body)
  await initDb()
  if (!(await updateCalendarEvent(String(body?.id ?? ''), String(body?.dashboardId ?? ''), c))) return fail('Data não encontrada.', 404)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  await initDb()
  await deleteCalendarEvent(String(body?.id ?? ''), String(body?.dashboardId ?? ''))
  return NextResponse.json({ ok: true })
})
