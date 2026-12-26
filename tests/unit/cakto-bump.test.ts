import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

import { POST } from '@/app/api/webhooks/[platform]/route'
import { db, newId } from '@/lib/db'
import { freshDashboard } from './helpers'

const post = (id: string, body: unknown) =>
  POST(new NextRequest(`http://localhost/api/webhooks/cakto?id=${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ platform: 'cakto' }) })

const order = (id: string, amount: number, product: string, event = 'purchase_approved') => ({
  event, data: {
    id, refId: 'REF-SHARED', amount, status: 'paid', paymentMethod: 'pix', createdAt: new Date(Date.now() - 600e3).toISOString(),
    customer: { name: 'Caio', email: 'caio@x.com' }, product: { id: product, name: product }, offer: { name: product },
  },
})

describe('order bump da Cakto como pedido separado', () => {
  it('bump com o mesmo refId e valor diferente vira pedido proprio e conta no faturamento', async () => {
    const dashboardId = await freshDashboard()
    const hookId = newId()
    await db.execute({ sql: `INSERT INTO webhooks (id, dashboard_id, name, platform) VALUES (?,?,?,?)`, args: [hookId, dashboardId, 'W', 'cakto'] })
    await post(hookId, order('main-1', 97, 'Curso'))
    await post(hookId, order('bump-1', 27, 'Bonus'))
    const rows = (await db.execute({ sql: `SELECT external_id, status, gross_cents FROM orders WHERE dashboard_id = ? ORDER BY gross_cents DESC`, args: [dashboardId] })).rows
    expect(rows.map((r) => [r.external_id, r.status, Number(r.gross_cents)])).toEqual([['main-1', 'paid', 9700], ['bump-1', 'paid', 2700]])
  })

  it('aviso pago do mesmo pedido (mesmo valor, outro id) ainda casa com o pendente', async () => {
    const dashboardId = await freshDashboard()
    const hookId = newId()
    await db.execute({ sql: `INSERT INTO webhooks (id, dashboard_id, name, platform) VALUES (?,?,?,?)`, args: [hookId, dashboardId, 'W', 'cakto'] })
    await post(hookId, order('pend-1', 97, 'Curso', 'pix_gerado'))
    await post(hookId, order('paid-1', 97, 'Curso'))
    const rows = (await db.execute({ sql: `SELECT external_id, status FROM orders WHERE dashboard_id = ?`, args: [dashboardId] })).rows
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('paid')
  })
})
