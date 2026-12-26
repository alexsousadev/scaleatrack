import { db, initDb } from '../db'
import { typedRows, type DbRow } from '../db/query'
import { asObject } from '../json'

/** Criterios do teste 1-3-1. Participacoes do ticket em fracao (0,05 = 5%). */
export type Criteria = { matureDays: number; pauseBelow: number; scaleAbove: number; cpvShare: number; checkoutShare: number }
export type CriteriaSettings = { base: Criteria; offers: Record<string, Criteria> }

export const DEFAULT_CRITERIA: Criteria = { matureDays: 2, pauseBelow: 1.3, scaleAbove: 2, cpvShare: 0.05, checkoutShare: 0.25 }

const key = (dashboardId: string) => `creative_tests:${dashboardId}`
const num = (v: unknown, min: number, max: number, fallback: number) => {
  const x = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v)
  return v === '' || v == null || !Number.isFinite(x) ? fallback : Math.min(Math.max(x, min), max)
}

export function cleanCriteria(rawInput: unknown, fallback: Criteria = DEFAULT_CRITERIA): Criteria {
  const input = asObject(rawInput)
  const c = input ?? {}
  const pauseBelow = num(c.pauseBelow, 0, 20, fallback.pauseBelow)
  return {
    matureDays: Math.round(num(c.matureDays, 0, 14, fallback.matureDays)),
    pauseBelow,
    scaleAbove: Math.max(pauseBelow, num(c.scaleAbove, 0, 50, fallback.scaleAbove)),
    cpvShare: num(c.cpvShare, 0.001, 1, fallback.cpvShare),
    checkoutShare: num(c.checkoutShare, 0.001, 1, fallback.checkoutShare),
  }
}

export function cleanSettings(rawInput: unknown): CriteriaSettings {
  const input = asObject(rawInput)
  const base = cleanCriteria(input?.base)
  const offers: Record<string, Criteria> = {}
  for (const [name, v] of Object.entries(input?.offers && typeof input.offers === 'object' ? input.offers : {}).slice(0, 100)) {
    if (name.trim() && v && typeof v === 'object') offers[name.slice(0, 200)] = cleanCriteria(v, base)
  }
  return { base, offers }
}

export async function getCriteria(dashboardId: string): Promise<CriteriaSettings> {
  await initDb()
  const r = typedRows<DbRow>(await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [key(dashboardId)] }))[0]
  try { return cleanSettings(r ? JSON.parse(String(r.value)) : null) } catch { return cleanSettings(null) }
}

export async function saveCriteria(dashboardId: string, rawInput: unknown): Promise<CriteriaSettings> {
  const input = asObject(rawInput)
  await initDb()
  const clean = cleanSettings(input)
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [key(dashboardId), JSON.stringify(clean)] })
  return clean
}

export const criteriaFor = (s: CriteriaSettings, offer: string | null) => (offer && s.offers[offer]) || s.base
