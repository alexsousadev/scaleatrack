import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))
vi.mock('@/lib/auth/panel-auth', () => ({ panelGuard: async () => null }))

import { POST as webhook } from '@/app/api/webhooks/[platform]/route'
import { POST as confirm } from '@/app/api/orders/confirm/route'
import { db, newId } from '@/lib/db'
import { freshDashboard } from './helpers'

const hook = (id: string, body: unknown) =>
  webhook(new NextRequest(`http://localhost/api/webhooks/kirvano?id=${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ platform: 'kirvano' }) })
const sale = (event: string) => ({
  event, sale_id: 'sale-c', total_price: 'R$ 97,00', created_at: new Date(Date.now() - 3600e3).toISOString(),
  customer: { name: 'Bia', email: 'bia@x.com' }, products: [{ name: 'Curso', price: 'R$ 97,00' }],
})
const callConfirm = (dashboardId: string, orderId: string) =>
  confirm(new NextRequest('http://localhost/api/orders/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dashboardId, orderId }) }), { params: Promise.resolve({}) })

describe('confirmar pagamento manualmente', () => {
  it('pendente vira paga e um aviso atrasado de pendente nao rebaixa', async () => {
    const dashboardId = await freshDashboard()
    const hookId = newId()
    await db.execute({ sql: `INSERT INTO webhooks (id, dashboard_id, name, platform) VALUES (?,?,?,?)`, args: [hookId, dashboardId, 'W', 'kirvano'] })
    await hook(hookId, sale('PIX_GENERATED'))
    const row = (await db.execute({ sql: `SELECT id, status FROM orders WHERE dashboard_id = ?`, args: [dashboardId] })).rows[0]
    expect(row.status).toBe('waiting_payment')

    expect((await callConfirm(dashboardId, String(row.id))).status).toBe(200)
    const after = (await db.execute({ sql: `SELECT status, approved_at FROM orders WHERE id = ?`, args: [row.id] })).rows[0]
    expect(after.status).toBe('paid')
    expect(after.approved_at).toBeTruthy()

    await hook(hookId, sale('PIX_GENERATED'))
    expect((await db.execute({ sql: `SELECT status FROM orders WHERE id = ?`, args: [row.id] })).rows[0].status).toBe('paid')

    expect((await callConfirm(dashboardId, String(row.id))).status).toBe(404)
  })
})
