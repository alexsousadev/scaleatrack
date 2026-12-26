import { db } from './db'
import { typedRows } from './db/query'

export const EXPENSE_CATEGORIES = ['ferramentas', 'proxy', 'dominio', 'equipe', 'iof', 'outros'] as const
/** one_time: valor unico na data. monthly: valor do mes, rateado por dia. fixed: valor por dia (legado). */
export const EXPENSE_KINDS = ['one_time', 'monthly', 'fixed'] as const

const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`))

const dayMs = 86400000
const daysIn = (day: string) => { const d = new Date(`${day}T00:00:00Z`); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() }

/** Quanto da despesa cai dentro do periodo (datas locais AAAA-MM-DD). */
export function expenseInRange(e: { kind: string; amount_cents: number; date: string | null; end_date?: string | null }, from: string, to: string): number {
  const amount = Number(e.amount_cents) || 0
  if (e.kind === 'one_time') return !e.date || (e.date >= from && e.date <= to) ? amount : 0
  const start = e.date && e.date > from ? e.date : from
  const end = e.end_date && e.end_date < to ? e.end_date : to
  if (start > end) return 0
  if (e.kind === 'fixed') return amount * (Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / dayMs) + 1)
  let total = 0
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += dayMs) {
    total += amount / daysIn(new Date(t).toISOString().slice(0, 10))
  }
  return Math.round(total)
}

export async function expensesTotal(dashboardId: string, from: string, to: string) {
  const r = await db.execute({ sql: `SELECT kind, amount_cents, date, end_date FROM expenses WHERE dashboard_id = ?`, args: [dashboardId] })
  return typedRows<{ kind: string; amount_cents: number; date: string | null; end_date: string | null }>(r).reduce((sum, e) => sum + expenseInRange(e, from, to), 0)
}
