import { db, initDb } from '../db'
import { typedRows, type DbRow } from '../db/query'
import { converter } from '../fx'
import { capRoom, cleanCap, type BudgetCap } from './rule-config'

const key = (dashboardId: string) => `budget_cap:${dashboardId}`

export async function getBudgetCap(dashboardId: string): Promise<BudgetCap> {
  await initDb()
  const r = typedRows<DbRow>(await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [key(dashboardId)] }))[0]
  try { return cleanCap(JSON.parse(String(r?.value || '{}'))) } catch { return cleanCap({}) }
}

export async function saveBudgetCap(dashboardId: string, input: unknown): Promise<BudgetCap> {
  const cap = cleanCap(input)
  await initDb()
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [key(dashboardId), JSON.stringify(cap)] })
  return cap
}

/** Soma dos orcamentos diarios do que esta no ar (campanha ou conjunto, onde o orcamento fica). */
export async function activeBudgets(dashboardId: string) {
  await initDb()
  const [rows, accounts, op] = await Promise.all([
    db.execute({ sql: `SELECT object_id, account_id, daily_budget_cents AS budget_cents FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level IN ('campaign', 'adset') AND effective_status = 'ACTIVE' AND daily_budget_cents > 0`, args: [dashboardId] }),
    db.execute({ sql: `SELECT account_id, currency FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta'`, args: [dashboardId] }),
    db.execute({ sql: `SELECT currency FROM dashboards WHERE id = ?`, args: [dashboardId] }),
  ])
  const currency = String((op.rows[0] as DbRow)?.currency || 'BRL')
  const money = new Map(accounts.rows.map((a) => [String(a.account_id), String(a.currency || currency)]))
  const day = new Date().toISOString().slice(0, 10)
  const rates = new Map<string, number>()
  const byAccount: Record<string, number> = {}
  const items = new Map<string, number>()
  let total = 0
  for (const r of rows.rows) {
    const acc = String(r.account_id), cents = Number(r.budget_cents), m = money.get(acc) || currency
    if (!rates.has(m)) rates.set(m, (await converter(m, currency, day, day).then((f) => f(1e6, day) / 1e6).catch(() => 1)))
    byAccount[acc] = (byAccount[acc] ?? 0) + cents
    total += cents * rates.get(m)!
    items.set(String(r.object_id), cents)
  }
  return { total: Math.round(total), byAccount, items, rates, money, currency }
}

/**
 * Quanto o orcamento deste item ainda pode crescer sem passar do teto (moeda da conta). Nulo: sem teto.
 * `live`: valor atual na Meta, que vale no lugar do ultimo sincronizado.
 */
export async function budgetRoom(dashboardId: string, id: string, accountId: string, live: number): Promise<number | null> {
  const cap = await getBudgetCap(dashboardId)
  if (!cap.total && !cap.accounts[accountId]) return null
  const a = await activeBudgets(dashboardId)
  const cached = a.items.get(id) ?? 0
  const rate = a.rates.get(a.money.get(accountId) || a.currency) ?? 1
  const spentAccount = (a.byAccount[accountId] ?? 0) - cached + live
  return capRoom(cap, accountId, a.total - cached * rate + live * rate, spentAccount, rate)
}

/** Valida se ativar novos lancamentos respeita o teto diario da operacao e de cada conta. */
export async function checkLaunchBudgetCap(
  dashboardId: string,
  additions: { accountId: string; dailyCents: number }[],
): Promise<string | null> {
  const valid = additions.filter((x) => x.accountId && x.dailyCents > 0)
  if (!valid.length) return null
  const cap = await getBudgetCap(dashboardId)
  if (!cap.total && !valid.some((x) => cap.accounts[x.accountId] > 0)) return null
  const a = await activeBudgets(dashboardId)
  const day = new Date().toISOString().slice(0, 10)
  let extraTotal = 0
  const extraAccount: Record<string, number> = {}
  for (const item of valid) {
    const cur = a.money.get(item.accountId) || a.currency
    if (!a.rates.has(cur)) a.rates.set(cur, await converter(cur, a.currency, day, day).then((f) => f(1e6, day) / 1e6).catch(() => 1))
    const rate = a.rates.get(cur) ?? 1
    const spentAcc = (a.byAccount[item.accountId] ?? 0) + (extraAccount[item.accountId] ?? 0)
    const room = capRoom(cap, item.accountId, a.total + extraTotal, spentAcc, rate)
    if (room != null && item.dailyCents > room) {
      return `Passaria do teto diário de verba configurado em Regras > Teto diário. Disponível para esta conta: ${(room / 100).toFixed(2).replace('.', ',')} ${cur}.`
    }
    extraAccount[item.accountId] = (extraAccount[item.accountId] ?? 0) + item.dailyCents
    extraTotal += item.dailyCents * rate
  }
  return null
}
