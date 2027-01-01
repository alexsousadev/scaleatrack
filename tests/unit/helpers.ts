import { vi } from 'vitest'
import type { MetaApiError } from '@/lib/meta/client'
import { db, initDb, newId } from '@/lib/db'

export async function freshDashboard(currency = 'BRL') {
  await initDb()
  const id = newId()
  await db.execute({ sql: `INSERT INTO dashboards (id, name, currency) VALUES (?, 'T', ?)`, args: [id, currency] })
  return id
}

export type OrderSeed = {
  status: string
  net: number
  gross?: number
  cost?: number
  tax?: number
  at?: string
  parentId?: string | null
  method?: string
}

export async function seedOrder(dashboardId: string, o: OrderSeed) {
  const id = newId()
  await db.execute({
    sql: `INSERT INTO orders (id, dashboard_id, platform, external_id, status, payment_method, gross_cents, net_cents, cost_cents, tax_cents, created_at, parent_id)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [id, dashboardId, 'kirvano', id, o.status, o.method ?? 'pix', o.gross ?? o.net, o.net, o.cost ?? 0, o.tax ?? 0, o.at ?? '2026-09-02T15:00:00.000Z', o.parentId ?? null],
  })
  return id
}

export async function seedSpend(dashboardId: string, adId: string, date: string, cents: number) {
  await db.execute({
    sql: `INSERT INTO ad_insights (dashboard_id, platform, date, account_id, campaign_id, ad_id, spend_cents, impressions, clicks, link_clicks)
          VALUES (?, 'meta', ?, 'acc1', 'c1', ?, ?, 1000, 50, 40)`,
    args: [dashboardId, date, adId, cents],
  })
}

export function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (url: string | URL, init?: RequestInit) => handler(String(url), init))
  vi.stubGlobal('fetch', fn)
  return fn
}

export const rejection = (p: Promise<unknown>) => p.then(() => { throw new Error('esperava rejeicao') }, (e: unknown) => e as MetaApiError)

/** Responde um POST /?batch= montando cada sub-resposta com o corpo que o handler der para a relative_url. */
export function batchReply(init: RequestInit | undefined, body: (relativeUrl: string) => unknown) {
  const reqs: { relative_url: string }[] = JSON.parse(new URLSearchParams(String(init?.body)).get('batch') || '[]')
  return reqs.map((r) => ({ code: 200, body: JSON.stringify(body(r.relative_url)) }))
}
