import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

vi.mock('@/lib/auth/panel-auth', () => ({ panelGuard: async () => null }))

import { db, newId } from '@/lib/db'
import { notifyOrder } from '@/lib/notifications/notifications'
import type { NormalizedOrder } from '@/lib/orders/adapters'
import { latestNotificationId, notificationsAfter } from '@/lib/repo/notifications'
import { freshDashboard } from './helpers'

const order = (over: Partial<NormalizedOrder>): NormalizedOrder => ({
  externalId: newId(), status: 'paid', grossCents: 10000, netCents: 10000, utms: {} as NormalizedOrder['utms'],
  createdAt: new Date().toISOString(), items: [{ productName: 'Curso' }], ...over,
})
const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString()
const count = async (d: string) => Number((await db.execute({ sql: `SELECT COUNT(*) AS c FROM notifications WHERE dashboard_id = ?`, args: [d] })).rows[0].c)

describe('aviso de pagamento tardio', () => {
  it('Pix criado ha 3 dias e pago agora avisa (conta da aprovacao, nao da criacao)', async () => {
    const d = await freshDashboard()
    await notifyOrder(d, 'kirvano', order({ createdAt: ago(72), approvedAt: ago(0.1) }))
    expect(await count(d)).toBe(1)
  })

  it('venda reenviada com aprovacao de mais de 24h nao avisa', async () => {
    const d = await freshDashboard()
    await notifyOrder(d, 'kirvano', order({ createdAt: ago(80), approvedAt: ago(48) }))
    expect(await count(d)).toBe(0)
  })

  it('paga sem data de aprovacao conta como agora', async () => {
    const d = await freshDashboard()
    await notifyOrder(d, 'kirvano', order({ createdAt: ago(72), approvedAt: null }))
    expect(await count(d)).toBe(1)
  })

  it('pendente antigo continua sem avisar', async () => {
    const d = await freshDashboard()
    await notifyOrder(d, 'kirvano', order({ status: 'waiting_payment', createdAt: ago(48) }))
    expect(await count(d)).toBe(0)
  })
})

describe('GET /api/notifications', () => {
  it('devolve tambem os avisos silenciosos, marcados', async () => {
    const d = await freshDashboard()
    const before = await latestNotificationId()
    for (const [key, silent] of [['a', 0], ['b', 1]] as const) {
      await db.execute({ sql: `INSERT INTO notifications (dashboard_id, dedupe_key, kind, title, body, silent) VALUES (?,?,?,?,?,?)`, args: [d, key, 'sale', 'Venda', '', silent] })
    }
    const { GET } = await import('@/app/api/notifications/route')
    const res = await GET(new NextRequest(`http://localhost/api/notifications?after=${before}`), { params: Promise.resolve({}) } as never)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.items.map((n: { silent: boolean }) => n.silent)).toEqual([false, true])
    expect((await notificationsAfter(before)).length).toBe(2)
  })
})
