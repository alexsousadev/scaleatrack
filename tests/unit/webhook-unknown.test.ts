import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

import { POST } from '@/app/api/webhooks/[platform]/route'
import { db, initDb, newId } from '@/lib/db'
import { MIGRATIONS } from '@/lib/db/migrations'
import { webhookEventSummary } from '@/lib/repo/integrations'
import { payloadSample, unknownEvent } from '@/lib/orders/webhook-sample'
import { freshDashboard } from './helpers'

async function hook(platform = 'kirvano') {
  const dashboardId = await freshDashboard()
  const id = newId()
  await db.execute({ sql: `INSERT INTO webhooks (id, dashboard_id, name, platform) VALUES (?,?,?,?)`, args: [id, dashboardId, 'W', platform] })
  return { id, dashboardId }
}

const send = (id: string, platform: string, body: unknown) =>
  POST(new NextRequest(`http://localhost/api/webhooks/${platform}?id=${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ platform }) })

describe('eventos com status desconhecido', () => {
  it('a migracao 2 existe e criou a coluna sample', async () => {
    await initDb()
    expect(MIGRATIONS.map((m) => m.version)).toContain(2)
    const cols = (await db.execute(`PRAGMA table_info(webhook_log)`)).rows.map((r) => r.name)
    expect(cols).toContain('sample')
  })

  it('grava unknown:<status>, amostra sem dados pessoais, e responde 200', async () => {
    const { id, dashboardId } = await hook()
    const res = await send(id, 'kirvano', {
      event: 'SALE_ON_HOLD', sale_id: 's1', total_price: 'R$ 10,00',
      customer: { name: 'Ana Souza', email: 'ana@x.com', phone_number: '11999998888', document: '12345678900' },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, ignored: true })
    const rows = await webhookEventSummary(dashboardId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ event: 'unknown:SALE_ON_HOLD', result: 'ignored', total: 1 })
    expect(rows[0].sample).toContain('SALE_ON_HOLD')
    expect(rows[0].sample).toContain('s1')
    for (const pii of ['Ana', 'ana@x.com', '11999998888', '12345678900']) expect(rows[0].sample).not.toContain(pii)
    const orders = await db.execute({ sql: `SELECT COUNT(*) AS c FROM orders WHERE dashboard_id = ?`, args: [dashboardId] })
    expect(orders.rows[0].c).toBe(0)
  })

  it('repete o mesmo status somando e mantendo a amostra', async () => {
    const { id, dashboardId } = await hook('generic')
    await send(id, 'generic', { order_id: 'a', status: 'weird', amount: 1 })
    await send(id, 'generic', { order_id: 'b', status: 'weird', amount: 1 })
    const rows = await webhookEventSummary(dashboardId)
    expect(rows[0]).toMatchObject({ event: 'unknown:weird', total: 2 })
    expect(rows[0].sample).toContain('weird')
  })

  it('evento reconhecido continua registrado pelo status e sem amostra', async () => {
    const { id, dashboardId } = await hook('generic')
    await send(id, 'generic', { order_id: 'a', status: 'paid', amount: 1 })
    const rows = await webhookEventSummary(dashboardId)
    expect(rows[0]).toMatchObject({ result: 'paid', sample: null })
  })

  it('carrinho abandonado e aviso sem status nao sao marcados como desconhecidos', () => {
    expect(unknownEvent({ event: 'checkout_abandonment', data: {} })).toBeNull()
    expect(unknownEvent({ foo: 1 })).toBeNull()
    expect(unknownEvent({ event: 'X' })).toBe('unknown:X')
  })

  it('a amostra e truncada', () => {
    expect(payloadSample({ event: 'e', items: Array.from({ length: 500 }, (_, i) => ({ ['k' + i]: 'v'.repeat(70) })) }).length).toBeLessThanOrEqual(1800)
  })
})
