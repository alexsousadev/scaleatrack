import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

import { POST } from '@/app/api/collect/route'
import { db, newId } from '@/lib/db'
import { freshDashboard } from './helpers'

let n = 0
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest('http://localhost/api/collect', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': `10.0.0.${++n}`, 'user-agent': 'vitest', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }))

const count = async (table: string, d: string) => Number((await db.execute({ sql: `SELECT COUNT(*) AS c FROM ${table} WHERE dashboard_id = ?`, args: [d] })).rows[0].c)

describe('POST /api/collect', () => {
  it('page_view valido grava visita e evento', async () => {
    const d = await freshDashboard()
    const res = await post({
      dashboardId: d, type: 'page_view', visitorId: 'vis-abcdef123456', sessionId: 's1', url: 'https://lp.test/x',
      utms: { utm_campaign: 'camp' }, clickIds: { fbclid: 'FB1' },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(await count('visits', d)).toBe(1)
    expect(await count('events', d)).toBe(1)
    const v = (await db.execute({ sql: `SELECT utm_campaign, fbclid, ip FROM visits WHERE dashboard_id = ?`, args: [d] })).rows[0]
    expect(v).toMatchObject({ utm_campaign: 'camp', fbclid: 'FB1' })
  })

  it('evento com pixel habilitado enfileira CAPI com o mesmo event_id', async () => {
    const d = await freshDashboard()
    const pid = newId()
    await db.execute({ sql: `INSERT INTO pixels (id, dashboard_id, name, send_lead) VALUES (?,?,?,1)`, args: [pid, d, 'P'] })
    const res = await post({ dashboardId: d, type: 'lead', visitorId: 'vis-abcdef123456', eventId: 'evt-77', url: 'https://lp.test/x', user: { email: 'a@b.com' } })
    expect(res.status).toBe(200)
    const q = (await db.execute({ sql: `SELECT event_name, event_id FROM capi_queue WHERE pixel_id = ?`, args: [pid] })).rows
    expect(q).toMatchObject([{ event_name: 'Lead', event_id: 'evt-77' }])
  })

  it('rejeita tipo desconhecido, sem dashboard e JSON invalido (400)', async () => {
    const d = await freshDashboard()
    expect((await post({ dashboardId: d, type: 'purchase' })).status).toBe(400)
    expect((await post({ type: 'page_view' })).status).toBe(400)
    expect((await post('{nao e json')).status).toBe(400)
    expect(await count('events', d)).toBe(0)
  })

  it('dashboard inexistente responde 404 e payload grande 413', async () => {
    expect((await post({ dashboardId: 'nao-existe', type: 'page_view' })).status).toBe(404)
    expect((await post({ dashboardId: 'x', type: 'page_view', pad: 'a'.repeat(20000) })).status).toBe(413)
  })

  it('dominio fora do permitido pelo pixel e bloqueado (403) e nada e gravado', async () => {
    const d = await freshDashboard()
    await db.execute({ sql: `INSERT INTO pixels (id, dashboard_id, name, allowed_domain) VALUES (?,?,?,?)`, args: [newId(), d, 'P', 'meusite.com'] })
    const res = await post({ dashboardId: d, type: 'page_view', visitorId: 'vis-abcdef123456', sessionId: 's1', url: 'https://clone.evil/x' })
    expect(res.status).toBe(403)
    expect(await count('events', d)).toBe(0)
  })

  it('limita requisicoes por IP (429)', async () => {
    const ip = { 'x-real-ip': '203.0.113.9' }
    let last = 0
    for (let i = 0; i < 125; i++) last = (await post({ type: 'nope' }, ip)).status
    expect(last).toBe(429)
  })

  it('forjar x-vercel-forwarded-for ou inicio de x-forwarded-for nao burla o rate limit', async () => {
    let last = 0
    for (let i = 0; i < 125; i++) {
      last = (await post({ type: 'nope' }, {
        'x-vercel-forwarded-for': `198.51.100.${i % 250}`,
        'x-forwarded-for': `192.0.2.${i % 250}, 203.0.113.55`,
      })).status
    }
    expect(last).toBe(429)
  })
})
