import { db, initDb } from './db'
import type { Args, DbRow } from './db/query'
import { buildRange, getSummary, type Filters, type Range } from './metrics'
import { asObject } from './json'

const dayMs = 86400000
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * dayMs).toISOString().slice(0, 10)
const n = (v: unknown) => Number(v || 0)

/** Periodo imediatamente anterior, do mesmo tamanho. */
export function previousRange(range: Range, tzOffset: number): Range {
  const days = Math.round((Date.parse(`${range.toLocal}T00:00:00Z`) - Date.parse(`${range.fromLocal}T00:00:00Z`)) / dayMs) + 1
  return buildRange(addDays(range.fromLocal, -days), addDays(range.fromLocal, -1), tzOffset)
}

export type Goal = { dailyCents: number; monthlyCents: number }
const goalKey = (dashboardId: string) => `goal:${dashboardId}`

export async function getGoal(dashboardId: string): Promise<Goal> {
  await initDb()
  const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [goalKey(dashboardId)] })
  try {
    const j = JSON.parse(String((r.rows[0] as DbRow)?.value ?? '{}'))
    return { dailyCents: Math.max(0, Math.round(n(j.dailyCents))), monthlyCents: Math.max(0, Math.round(n(j.monthlyCents))) }
  } catch { return { dailyCents: 0, monthlyCents: 0 } }
}

export async function saveGoal(dashboardId: string, rawInput: unknown): Promise<Goal> {
  const input = asObject(rawInput)
  const clean = (v: unknown) => {
    const c = Math.round(Number(v ?? 0))
    if (!Number.isFinite(c) || c < 0 || c > 1e13) throw new Response(JSON.stringify({ error: 'Meta inválida.' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
    return c
  }
  const goal = { dailyCents: clean(input?.dailyCents), monthlyCents: clean(input?.monthlyCents) }
  await initDb()
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [goalKey(dashboardId), JSON.stringify(goal)] })
  return goal
}

const pctDelta = (now: number, before: number) => (before > 0 ? (now - before) / before : before === 0 && now === 0 ? 0 : null)

const CACHE_MAX = 200
const MONTH_TTL_MS = 5 * 60 * 1000
const HIST_TTL_MS = 15 * 60 * 1000
const PREV_TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { at: number; value: Promise<any> }>()

function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && hit.at > now) return hit.value
  if (cache.size >= CACHE_MAX) {
    for (const [k, v] of cache) if (v.at <= now) cache.delete(k)
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
  }
  const value = load()
  cache.set(key, { at: now + ttlMs, value })
  value.catch(() => cache.delete(key))
  return value
}

const sortList = (xs?: string[] | null) => (xs?.length ? [...xs].sort() : null)
const filtersKey = (f: Filters) =>
  JSON.stringify({
    p: sortList(f.productNames),
    pl: sortList(f.platforms),
    ts: f.trafficSource ?? null,
    a: sortList(f.adAccountIds),
    o: sortList(f.orderIds),
    c: sortList(f.campaignIds),
  })

/** Deltas, meta e projecao que acompanham o resumo do dashboard. */
export async function summaryExtras(dashboardId: string, range: Range, filters: Filters, tzOffset: number, current: Awaited<ReturnType<typeof getSummary>>) {
  const prevRange = previousRange(range, tzOffset)
  const today = new Date(Date.now() + tzOffset * 3600 * 1000).toISOString().slice(0, 10)
  const month = today.slice(0, 7)
  const fKey = filtersKey(filters)
  const goal = await getGoal(dashboardId)
  const monthRange = goal.monthlyCents > 0 ? buildRange(`${month}-01`, today, tzOffset) : null
  const [prev, monthSummary] = await Promise.all([
    prevRange.toLocal < today
      ? cached(`prev:${dashboardId}:${prevRange.fromLocal}:${prevRange.toLocal}:${fKey}`, PREV_TTL_MS, () => getSummary(dashboardId, prevRange, filters))
      : getSummary(dashboardId, prevRange, filters),
    monthRange
      ? cached(`month:${dashboardId}:${month}:${today}:${fKey}`, MONTH_TTL_MS, () => getSummary(dashboardId, monthRange, filters))
      : null,
  ])

  const delta = {
    revenue: pctDelta(current.revenue, prev.revenue),
    profit: prev.profit > 0 ? pctDelta(current.profit, prev.profit) : null,
    spend: pctDelta(current.spend, prev.spend),
    roas: current.roas != null && prev.roas ? pctDelta(current.roas, prev.roas) : null,
    sales: pctDelta(current.ordersCount.approved, prev.ordersCount.approved),
  }
  const days = Math.round((Date.parse(`${range.toLocal}T00:00:00Z`) - Date.parse(`${range.fromLocal}T00:00:00Z`)) / dayMs) + 1

  return {
    previous: { from: prevRange.fromLocal, to: prevRange.toLocal, revenue: prev.revenue, profit: prev.profit, spend: prev.spend, roas: prev.roas, sales: prev.ordersCount.approved },
    delta,
    goal: { ...goal, days, monthProfit: monthSummary?.profit ?? 0, monthLabel: month },
    projection: range.fromLocal === today && range.toLocal === today ? await projectDay(dashboardId, range, filters, fKey, tzOffset, current) : null,
  }
}

/** Fecha o dia pelo ritmo historico por hora (14 dias); sem historico, ritmo linear. */
async function projectDay(dashboardId: string, range: Range, filters: Filters, fKey: string, tzOffset: number, cur: Awaited<ReturnType<typeof getSummary>>) {
  const now = new Date(Date.now() + tzOffset * 3600 * 1000)
  const hoursDone = now.getUTCHours() + now.getUTCMinutes() / 60
  if (hoursDone < 1) return null
  const perHour = await cached(`hist:${dashboardId}:${range.fromLocal}:${fKey}`, HIST_TTL_MS, async () => {
    const hist = buildRange(addDays(range.fromLocal, -14), addDays(range.fromLocal, -1), tzOffset)
    const past = await getSummary(dashboardId, hist, filters)
    const buckets = new Array<number>(24).fill(0)
    for (const r of past.byHour as any[]) buckets[Math.min(23, Math.max(0, n(r.hour)))] += n(r.revenue)
    return buckets
  })
  const total = perHour.reduce((a, b) => a + b, 0)
  const whole = Math.floor(hoursDone)
  const done = perHour.slice(0, whole).reduce((a, b) => a + b, 0) + perHour[whole] * (hoursDone - whole)
  const share = total > 0 && done > 0 ? done / total : hoursDone / 24
  const revenue = Math.round(cur.revenue / Math.max(share, 0.02))
  const spend = Math.round(cur.spend / Math.max(hoursDone / 24, 0.02))
  const variable = cur.revenue > 0 ? (cur.cost + cur.tax) / cur.revenue : 0
  const profit = Math.round(revenue - spend - revenue * variable - cur.otherExpenses)
  return { revenue, spend, profit, share, method: total > 0 && done > 0 ? 'historico' : 'linear' }
}

/** Lucro por dia da semana x hora (fuso da operacao). */
export async function heatmap(dashboardId: string, range: Range, filters: Filters) {
  await initDb()
  const shift = `${(Date.parse(`${range.fromLocal}T00:00:00Z`) - Date.parse(range.fromUtc)) / 60000} minutes`
  const local = `datetime(o.created_at, '${shift}')`
  const oargs: Args = [dashboardId, range.fromUtc, range.toUtc]
  let ofilter = ''
  if (filters.adAccountIds?.length) { ofilter += ` AND o.account_id IN (${filters.adAccountIds.map(() => '?').join(',')})`; oargs.push(...filters.adAccountIds) }
  if (filters.orderIds) { ofilter += ` AND o.id IN (SELECT value FROM json_each(?))`; oargs.push(JSON.stringify(filters.orderIds)) }
  const sargs: Args = [dashboardId, range.fromLocal, range.toLocal]
  let sfilter = ''
  if (filters.adAccountIds?.length) { sfilter += ` AND account_id IN (${filters.adAccountIds.map(() => '?').join(',')})`; sargs.push(...filters.adAccountIds) }
  if (filters.campaignIds) { sfilter += ` AND campaign_id IN (SELECT value FROM json_each(?))`; sargs.push(JSON.stringify(filters.campaignIds)) }

  const [orders, spend] = await Promise.all([
    db.execute({
      sql: `SELECT CAST(strftime('%w', ${local}) AS INTEGER) AS dow, CAST(substr(${local}, 12, 2) AS INTEGER) AS hour,
                   SUM(CASE WHEN o.parent_id IS NULL THEN 1 ELSE 0 END) AS sales, SUM(o.net_cents) AS revenue, SUM(o.cost_cents + o.tax_cents) AS costs
            FROM orders o WHERE o.dashboard_id = ? AND o.created_at BETWEEN ? AND ? AND o.status = 'paid'${ofilter} GROUP BY dow, hour`,
      args: oargs,
    }),
    db.execute({
      sql: `SELECT CAST(strftime('%w', date) AS INTEGER) AS dow, hour, SUM(spend_cents) AS spend
            FROM ad_hourly WHERE dashboard_id = ? AND date BETWEEN ? AND ?${sfilter} GROUP BY dow, hour`,
      args: sargs,
    }),
  ])
  const cells = new Map<string, { dow: number; hour: number; sales: number; revenue: number; spend: number; profit: number }>()
  const cell = (dow: number, hour: number) => {
    const k = `${dow}:${hour}`
    if (!cells.has(k)) cells.set(k, { dow, hour, sales: 0, revenue: 0, spend: 0, profit: 0 })
    return cells.get(k)!
  }
  for (const r of orders.rows) { const c = cell(n(r.dow), n(r.hour)); c.sales += n(r.sales); c.revenue += n(r.revenue); c.profit += n(r.revenue) - n(r.costs) }
  for (const r of spend.rows) { const c = cell(n(r.dow), n(r.hour)); c.spend += n(r.spend); c.profit -= n(r.spend) }
  return [...cells.values()]
}
