import { createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

import { GET, POST } from '@/app/api/webhooks/[platform]/route'
import { seal } from '@/lib/auth/secret-box'
import { db, newId } from '@/lib/db'
import { freshDashboard } from './helpers'

const ctx = (platform: string) => ({ params: Promise.resolve({ platform }) })

async function hook(opts: { secret?: string | null; platform?: string; enabled?: number } = {}) {
  const dashboardId = await freshDashboard()
  const id = newId()
  await db.execute({
    sql: `INSERT INTO webhooks (id, dashboard_id, name, platform, enabled, secret) VALUES (?,?,?,?,?,?)`,
    args: [id, dashboardId, 'W', opts.platform ?? 'generic', opts.enabled ?? 1, opts.secret ?? null],
  })
  return { id, dashboardId }
}

const sale = (over: Record<string, unknown> = {}) => ({
  order_id: `ord-${newId()}`, status: 'paid', amount: 197, payment_method: 'pix',
  customer: { name: 'Ana Souza', email: 'ana@x.com' }, product: { name: 'Curso' }, created_at: '2026-09-02T15:00:00Z', ...over,
})

const send = (id: string, body: unknown, headers: Record<string, string> = {}, platform = 'generic', query = '') => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  return POST(new NextRequest(`http://localhost/api/webhooks/${platform}?id=${id}${query}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw,
  }), ctx(platform))
}

const orderOf = async (d: string, ext: string) =>
  (await db.execute({ sql: `SELECT status, gross_cents, net_cents FROM orders WHERE dashboard_id = ? AND external_id = ?`, args: [d, ext] })).rows[0]

describe('POST /api/webhooks/[platform]', () => {
  it('cria a venda quando o segredo bate', async () => {
    const { id, dashboardId } = await hook({ secret: 's3cr3t' })
    const body = sale()
    const res = await send(id, body, { 'x-webhook-secret': 's3cr3t' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true })
    expect(await orderOf(dashboardId, body.order_id)).toMatchObject({ status: 'paid', gross_cents: 19700 })
  })

  it('aceita assinatura HMAC sobre o corpo cru', async () => {
    const { id, dashboardId } = await hook({ secret: 's3cr3t' })
    const body = sale()
    const raw = JSON.stringify(body)
    const sig = createHmac('sha256', 's3cr3t').update(raw).digest('hex')
    expect((await send(id, raw, { 'x-webhook-signature': sig })).status).toBe(200)
    expect(await orderOf(dashboardId, body.order_id)).toBeTruthy()
  })

  it('segredo ou assinatura invalidos dao 401 e nao gravam', async () => {
    const { id, dashboardId } = await hook({ secret: 's3cr3t' })
    const body = sale()
    expect((await send(id, body, { 'x-webhook-secret': 'errado' })).status).toBe(401)
    expect((await send(id, body)).status).toBe(401)
    expect((await send(id, body, { 'x-webhook-signature': createHmac('sha256', 'outro').update(JSON.stringify(body)).digest('hex') })).status).toBe(401)
    expect(await orderOf(dashboardId, body.order_id)).toBeUndefined()
    const log = (await db.execute({ sql: `SELECT result FROM webhook_log WHERE hook_id = ?`, args: [`webhook:${id}`] })).rows
    expect(log[0].result).toBe('secret_error')
  })

  it('o mesmo pedido em novo evento atualiza a venda em vez de duplicar', async () => {
    const { id, dashboardId } = await hook()
    const body = sale({ status: 'pending' })
    await send(id, body)
    expect(await orderOf(dashboardId, body.order_id)).toMatchObject({ status: 'waiting_payment' })
    await send(id, { ...body, status: 'paid' })
    expect(await orderOf(dashboardId, body.order_id)).toMatchObject({ status: 'paid' })
    const c = await db.execute({ sql: `SELECT COUNT(*) AS c FROM orders WHERE dashboard_id = ?`, args: [dashboardId] })
    expect(c.rows[0].c).toBe(1)
  })

  it('webhook inexistente ou desativado responde 404; plataforma divergente 400; sem id 400', async () => {
    expect((await send('nao-existe', sale())).status).toBe(404)
    const off = await hook({ enabled: 0 })
    expect((await send(off.id, sale())).status).toBe(404)
    const kirvano = await hook({ platform: 'kirvano' })
    expect((await send(kirvano.id, sale(), {}, 'hotmart')).status).toBe(400)
    expect((await send('', sale())).status).toBe(400)
  })

  it('corpo vazio e so validacao; JSON invalido e ignorado com 200', async () => {
    const { id } = await hook()
    expect(await (await send(id, '')).json()).toEqual({ ok: true, endpoint: 'webhook' })
    expect(await (await send(id, '{quebrado')).json()).toEqual({ ok: true, ignored: 'payload_nao_json' })
  })

  it('GET valida o endpoint', async () => {
    const { id } = await hook()
    const ok = await GET(new NextRequest(`http://localhost/api/webhooks/generic?id=${id}`), ctx('generic'))
    expect(ok.status).toBe(200)
    const bad = await GET(new NextRequest(`http://localhost/api/webhooks/generic?id=zzz`), ctx('generic'))
    expect(bad.status).toBe(404)
  })

  it('valida segredo selado, mascara payload.secret em orders.raw e evita flood em webhook_log', async () => {
    const prevKey = process.env.DATA_ENCRYPTION_KEY
    process.env.DATA_ENCRYPTION_KEY = 'test-enc-key-for-webhooks'
    try {
      const { id, dashboardId } = await hook({ secret: seal('top-secret-123') })
      const body = sale({ secret: 'top-secret-123' })
      expect((await send(id, body, { 'x-webhook-secret': 'top-secret-123' })).status).toBe(200)
      const saved = (await db.execute({ sql: `SELECT raw FROM orders WHERE dashboard_id = ? AND external_id = ?`, args: [dashboardId, body.order_id] })).rows[0]
      expect(String(saved.raw)).not.toContain('top-secret-123')
      expect(String(saved.raw)).toContain('[redacted]')

      // Variar event com segredo errado gera apenas 1 linha _auth_error no webhook_log.
      const flood = await hook({ secret: seal('right-secret') })
      for (const evt of ['ev_a', 'ev_b', 'ev_c']) {
        expect((await send(flood.id, sale({ event: evt }), { 'x-webhook-secret': 'wrong', 'x-real-ip': '198.51.100.42' })).status).toBe(401)
      }
      const logs = (await db.execute({ sql: `SELECT event, result, total FROM webhook_log WHERE hook_id = ?`, args: [`webhook:${flood.id}`] })).rows
      expect(logs).toHaveLength(1)
      expect(logs[0]).toMatchObject({ event: '_auth_error', result: 'secret_error', total: 3 })
    } finally {
      if (prevKey === undefined) delete process.env.DATA_ENCRYPTION_KEY
      else process.env.DATA_ENCRYPTION_KEY = prevKey
    }
  })
})
