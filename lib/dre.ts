import { db, initDb } from './db'
import { typedRows, type DbRow } from './db/query'
import { expensesTotal } from './expenses'
import { asObject } from './json'
import { buildRange } from './metrics'

const n = (v: unknown) => Number(v || 0)

export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

export function monthRange(month: string, tzOffset: number) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return buildRange(`${month}-01`, `${month}-${String(last).padStart(2, '0')}`, tzOffset)
}

export type Dre = {
  month: string
  gross: number; gatewayFees: number; otherDeductions: number; net: number
  refunds: number; ads: number; tax: number; productCost: number; expenses: number; profit: number
  sales: number
}

/** DRE do mes no fuso da operacao. Lucro fecha com o do dashboard: liquido - anuncios - impostos - custos - despesas. */
export async function getDre(dashboardId: string, month: string, tzOffset: number): Promise<Dre> {
  await initDb()
  const range = monthRange(month, tzOffset)
  const [o, spend, expenses] = await Promise.all([
    db.execute({
      sql: `SELECT
              SUM(CASE WHEN status = 'paid' THEN gross_cents ELSE 0 END) AS gross,
              SUM(CASE WHEN status = 'paid' THEN gateway_fee_cents ELSE 0 END) AS fees,
              SUM(CASE WHEN status = 'paid' THEN net_cents ELSE 0 END) AS net,
              SUM(CASE WHEN status = 'paid' THEN tax_cents ELSE 0 END) AS tax,
              SUM(CASE WHEN status = 'paid' THEN cost_cents ELSE 0 END) AS cost,
              SUM(CASE WHEN status IN ('refunded','chargedback') THEN net_cents ELSE 0 END) AS refunds,
              SUM(CASE WHEN status = 'paid' AND parent_id IS NULL THEN 1 ELSE 0 END) AS sales
            FROM orders WHERE dashboard_id = ?1 AND created_at BETWEEN ?2 AND ?3`,
      args: [dashboardId, range.fromUtc, range.toUtc],
    }),
    db.execute({ sql: `SELECT SUM(spend_cents) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ?`, args: [dashboardId, range.fromLocal, range.toLocal] }),
    expensesTotal(dashboardId, range.fromLocal, range.toLocal),
  ])
  const r: DbRow = o.rows[0] ?? {}
  const gross = n(r.gross), gatewayFees = n(r.fees), net = n(r.net), tax = n(r.tax), productCost = n(r.cost)
  const ads = n(spend?.rows[0]?.spend)
  return {
    month, gross, gatewayFees, otherDeductions: gross - gatewayFees - net, net,
    refunds: n(r.refunds), ads, tax, productCost, expenses, sales: n(r.sales),
    profit: net - ads - tax - productCost - expenses,
  }
}

/* ---------- Socios e pro-labore ---------- */

export type Partner = { name: string; percent: number }
export type PartnerSettings = { partners: Partner[]; proLaboreCents: number }

const key = (dashboardId: string) => `partners:${dashboardId}`

/** Valida de forma estrita: devolve a mensagem de erro ou a configuracao limpa. */
export function cleanPartners(raw: unknown): string | PartnerSettings {
  const input = asObject(raw)
  if (!Array.isArray(input.partners)) return 'Configuração de sócios inválida.'
  if (input.partners.length > 10) return 'No máximo 10 sócios.'
  const partners: Partner[] = []
  for (const raw of input.partners) {
    const p = asObject(raw)
    const name = typeof p.name === 'string' ? p.name.trim().slice(0, 60) : ''
    const percent = Math.round(Number(p.percent) * 100) / 100
    if (!name) return 'Dê um nome para cada sócio.'
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return `Percentual inválido para ${name}.`
    partners.push({ name, percent })
  }
  if (partners.length && Math.abs(partners.reduce((s, p) => s + p.percent, 0) - 100) > 0.001) return 'A soma dos percentuais precisa ser 100%.'
  const pro = Math.round(Number(input.proLaboreCents ?? 0))
  if (!Number.isFinite(pro) || pro < 0 || pro > 1e12) return 'Pró-labore inválido.'
  return { partners, proLaboreCents: pro }
}

export async function getPartners(dashboardId: string): Promise<PartnerSettings> {
  await initDb()
  const r = typedRows<DbRow>(await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [key(dashboardId)] }))[0]
  try {
    const c = cleanPartners(JSON.parse(String(r?.value ?? '')))
    return typeof c === 'string' ? { partners: [], proLaboreCents: 0 } : c
  } catch { return { partners: [], proLaboreCents: 0 } }
}

export async function savePartners(dashboardId: string, input: unknown): Promise<PartnerSettings | string> {
  const clean = cleanPartners(input)
  if (typeof clean === 'string') return clean
  await initDb()
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [key(dashboardId), JSON.stringify(clean)] })
  return clean
}

/** Divide o que sobra depois do pro-labore. Centavos que sobram do arredondamento vao para o primeiro socio. */
export function splitProfit(profit: number, s: PartnerSettings) {
  const distributable = profit - s.proLaboreCents
  const shares = s.partners.map((p) => ({ name: p.name, percent: p.percent, cents: Math.floor((distributable * p.percent) / 100) }))
  if (shares.length) shares[0].cents += distributable - shares.reduce((t, x) => t + x.cents, 0)
  return { proLaboreCents: s.proLaboreCents, distributable, shares }
}
