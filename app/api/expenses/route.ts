import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { initDb } from '@/lib/db'
import { dashboardRowExists } from '@/lib/repo/dashboards'
import { deleteExpense, expenseOwned, insertExpense, listExpenses, updateExpense } from '@/lib/repo/finance'
import { EXPENSE_CATEGORIES, EXPENSE_KINDS, expenseInRange, isDay } from '@/lib/expenses'
import { readContext, bad } from '@/lib/request'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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
  if (!(await expenseOwned(dashboardId, id))) throw new Response(JSON.stringify({ error: 'Despesa não encontrada.' }), { status: 404 })
}

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range } = await readContext(req)
  const expenses = (await listExpenses(dashboardId)).map((e) => ({
    id: e.id, name: e.name, amountCents: Number(e.amount_cents), kind: e.kind, category: e.category || 'outros', date: e.date, endDate: e.end_date,
    inPeriod: expenseInRange(e, range.fromLocal, range.toLocal),
  }))
  return NextResponse.json({ expenses, total: expenses.reduce((s, e) => s + e.inPeriod, 0) })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional() }) }, async ({ body }) => {
  const c = clean(body)
  await initDb()
  if (!(await dashboardRowExists(String(body?.dashboardId ?? '')))) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 })
  const id = randomUUID()
  await insertExpense(id, body.dashboardId, c)
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const c = clean(body)
  await initDb()
  await owned(String(body?.dashboardId ?? ''), String(body?.id ?? ''))
  await updateExpense(body.id, body.dashboardId, c)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  await initDb()
  await owned(String(body?.dashboardId ?? ''), String(body?.id ?? ''))
  await deleteExpense(body.id, body.dashboardId)
  return NextResponse.json({ ok: true })
})
