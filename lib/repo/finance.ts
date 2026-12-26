import { queryOne, queryRows, run } from '../db/query'
import type { Args } from '../db/query'
import { invalidateSummaries } from '../summary-cache'

/* ---------- cashflow ---------- */

export type PayoutTermRow = { platform: string; payment_method: string; days: number }

export function payoutTerms(dashboardId: string) {
  return queryRows<PayoutTermRow>(`SELECT platform, payment_method, days FROM payout_terms WHERE dashboard_id = ?`, [dashboardId])
}

export function paidOrdersForPayout(dashboardId: string, since: string) {
  return queryRows<{ platform: string; method: string; net_cents: number; approved_at: string }>(
    `SELECT platform, COALESCE(NULLIF(payment_method, ''), 'credit_card') AS method, net_cents, COALESCE(approved_at, created_at) AS approved_at
            FROM orders WHERE dashboard_id = ? AND status = 'paid' AND refunded_at IS NULL AND COALESCE(approved_at, created_at) >= ?`,
    [dashboardId, since],
  )
}

export async function spendBetween(dashboardId: string, from: string, to: string) {
  const r = await queryOne<{ spend: number }>(`SELECT COALESCE(SUM(spend_cents), 0) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ?`, [dashboardId, from, to])
  return Number(r?.spend)
}

export async function orderPlatforms(dashboardId: string) {
  return (await queryRows<{ platform: string }>(`SELECT DISTINCT platform FROM orders WHERE dashboard_id = ?`, [dashboardId])).map((r) => String(r.platform))
}

export async function upsertPayoutTerm(dashboardId: string, platform: string, method: string, days: number) {
  await run(
    `INSERT INTO payout_terms (dashboard_id, platform, payment_method, days) VALUES (?,?,?,?)
          ON CONFLICT (dashboard_id, platform, payment_method) DO UPDATE SET days = excluded.days`,
    [dashboardId, platform, method, days],
  )
}

export async function deletePayoutTerm(dashboardId: string, platform: string, method: string) {
  await run(`DELETE FROM payout_terms WHERE dashboard_id = ? AND platform = ? AND payment_method = ?`, [dashboardId, platform, method])
}

/* ---------- expenses ---------- */

export type ExpenseListRow = { id: string; name: string; amount_cents: number; kind: string; category: string | null; date: string | null; end_date: string | null }
export type ExpenseFields = { name: string; amount: number; kind: string; category: string; date: Args[number]; endDate: Args[number] }

export function listExpenses(dashboardId: string) {
  return queryRows<ExpenseListRow>(`SELECT id, name, amount_cents, kind, category, date, end_date FROM expenses WHERE dashboard_id = ? ORDER BY COALESCE(date, '') DESC, created_at DESC`, [dashboardId])
}

export async function expenseOwned(dashboardId: string, id: string) {
  return !!(await queryOne(`SELECT id FROM expenses WHERE id = ? AND dashboard_id = ?`, [id, dashboardId]))
}

export async function insertExpense(id: string, dashboardId: Args[number], c: ExpenseFields) {
  await run(`INSERT INTO expenses (id, dashboard_id, name, amount_cents, kind, category, date, end_date) VALUES (?,?,?,?,?,?,?,?)`, [id, dashboardId, c.name, c.amount, c.kind, c.category, c.date, c.endDate])
  invalidateSummaries()
}

export async function updateExpense(id: Args[number], dashboardId: Args[number], c: ExpenseFields) {
  await run(`UPDATE expenses SET name = ?, amount_cents = ?, kind = ?, category = ?, date = ?, end_date = ? WHERE id = ? AND dashboard_id = ?`, [c.name, c.amount, c.kind, c.category, c.date, c.endDate, id, dashboardId])
  invalidateSummaries()
}

export async function deleteExpense(id: Args[number], dashboardId: Args[number]) {
  await run(`DELETE FROM expenses WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
  invalidateSummaries()
}

/* ---------- calendar_events ---------- */

export type CalendarEventListRow = { id: string; title: string; date: string; end_date: string | null; lead_days: number; note: string | null }
export type CalendarFields = { title: string; date: string; endDate: string | null; lead: number; note: string | null }

/** Evento entra se intersecta o ano: comeca ate 31/12 e termina (ou e, sem fim) a partir de 01/01. */
export function calendarEventsInYear(dashboardId: string, year: number) {
  return queryRows<CalendarEventListRow>(
    `SELECT id, title, date, end_date, lead_days, note FROM calendar_events
          WHERE dashboard_id = ? AND date <= ? AND COALESCE(end_date, date) >= ? ORDER BY date`,
    [dashboardId, `${year}-12-31`, `${year}-01-01`],
  )
}

export async function insertCalendarEvent(id: string, dashboardId: Args[number], c: CalendarFields) {
  await run(`INSERT INTO calendar_events (id, dashboard_id, title, date, end_date, lead_days, note) VALUES (?,?,?,?,?,?,?)`, [id, dashboardId, c.title, c.date, c.endDate, c.lead, c.note])
}

export async function updateCalendarEvent(id: string, dashboardId: string, c: CalendarFields) {
  const r = await run(`UPDATE calendar_events SET title = ?, date = ?, end_date = ?, lead_days = ?, note = ? WHERE id = ? AND dashboard_id = ?`, [c.title, c.date, c.endDate, c.lead, c.note, id, dashboardId])
  return r.rowsAffected
}

export async function deleteCalendarEvent(id: string, dashboardId: string) {
  await run(`DELETE FROM calendar_events WHERE id = ? AND dashboard_id = ?`, [id, dashboardId])
}
