import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { db, initDb } from '@/lib/db'
import { EXPENSE_CATEGORIES, EXPENSE_KINDS, expenseInRange, isDay } from '@/lib/expenses'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string) => new Response(JSON.stringify({ error }), { status: 400, headers: { 'Content-Type': 'application/json' } })

/** Valida o corpo; devolve os campos prontos para gravar. */
function clean(b: any) {
  const name = String(b?.name ?? '').trim().slice(0, 120)
  if (!name) throw bad('Informe o nome da despesa.')
  const amount = Math.round(Number(b?.amountCents))
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) throw bad('Informe um valor maior que zero.')
  const kind = String(b?.kind)
  if (!(EXPENSE_KINDS as readonly string[]).includes(kind)) throw bad('Tipo de despesa inválido.')
  const category = String(b?.category || 'outros')
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) throw bad('Categoria inválida.')
  const date = b?.date || null
  const endDate = b?.endDate || null
  if (kind === 'one_time' && !date) throw bad('Informe a data da despesa.')
  if (date && !isDay(date)) throw bad('Data inválida (use AAAA-MM-DD).')
  if (endDate && (!isDay(endDate) || (date && endDate < date))) throw bad('Data final inválida.')
  return { name, amount, kind, category, date, endDate: kind === 'one_time' ? null : endDate }
}

async function owned(dashboardId: string, id: string) {
  const r = await db.execute({ sql: `SELECT id FROM expenses WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] })
  if (!r.rows.length) throw new Response(JSON.stringify({ error: 'Despesa não encontrada.' }), { status: 404 })
}

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, range } = await readContext(req)
    const r = await db.execute({ sql: `SELECT id, name, amount_cents, kind, category, date, end_date FROM expenses WHERE dashboard_id = ? ORDER BY COALESCE(date, '') DESC, created_at DESC`, args: [dashboardId] })
    const expenses = (r.rows as any[]).map((e) => ({
      id: e.id, name: e.name, amountCents: Number(e.amount_cents), kind: e.kind, category: e.category || 'outros', date: e.date, endDate: e.end_date,
      inPeriod: expenseInRange(e, range.fromLocal, range.toLocal),
    }))
    return NextResponse.json({ expenses, total: expenses.reduce((s, e) => s + e.inPeriod, 0) })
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
    const d = await db.execute({ sql: `SELECT id FROM dashboards WHERE id = ?`, args: [String(body?.dashboardId ?? '')] })
    if (!d.rows.length) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
    const id = randomUUID()
    await db.execute({
      sql: `INSERT INTO expenses (id, dashboard_id, name, amount_cents, kind, category, date, end_date) VALUES (?,?,?,?,?,?,?,?)`,
      args: [id, body.dashboardId, c.name, c.amount, c.kind, c.category, c.date, c.endDate],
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
    await owned(String(body?.dashboardId ?? ''), String(body?.id ?? ''))
    await db.execute({
      sql: `UPDATE expenses SET name = ?, amount_cents = ?, kind = ?, category = ?, date = ?, end_date = ? WHERE id = ? AND dashboard_id = ?`,
      args: [c.name, c.amount, c.kind, c.category, c.date, c.endDate, body.id, body.dashboardId],
    })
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
    await owned(String(body?.dashboardId ?? ''), String(body?.id ?? ''))
    await db.execute({ sql: `DELETE FROM expenses WHERE id = ? AND dashboard_id = ?`, args: [body.id, body.dashboardId] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
