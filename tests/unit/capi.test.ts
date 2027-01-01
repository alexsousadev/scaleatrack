import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, newId } from '@/lib/db'
import { buildPayload, enqueueCapi, flushCapiQueue, hashEmail, hashPhone, normalizePhone, type CapiEvent } from '@/lib/meta/capi'
import { freshDashboard, stubFetch } from './helpers'

const sha = (v: string) => createHash('sha256').update(v).digest('hex')
const now = () => Math.floor(Date.now() / 1000)
const base: CapiEvent = { eventName: 'Purchase', eventId: 'ev1', eventTime: now() - 60 }

afterEach(() => vi.unstubAllGlobals())

describe('hash de PII', () => {
  it('email e normalizado antes do hash; invalido vira null', () => {
    expect(hashEmail('  Joao@Example.COM ')).toBe(sha('joao@example.com'))
    expect(hashEmail('sem-arroba')).toBeNull()
  })

  it('telefone BR sem DDI ganha 55', () => {
    expect(normalizePhone('(11) 91234-5678')).toBe('5511912345678')
    expect(hashPhone('11912345678', 'BR')).toBe(sha('5511912345678'))
    expect(normalizePhone('123')).toBeNull()
  })
})

describe('buildPayload', () => {
  it('nunca envia PII em texto puro e hasheia nomes sem acento', () => {
    const p = buildPayload({
      ...base, email: 'Ana@x.com', phone: '11912345678', country: 'Brasil', firstName: 'João', lastName: 'Da Silva',
      city: 'São Paulo', state: 'São Paulo', zip: '01310-100', visitorId: 'v1',
    }, 'no_ip')
    const u = p.user_data as Record<string, string[]>
    expect(u.em).toEqual([sha('ana@x.com')])
    expect(u.ph).toEqual([sha('5511912345678')])
    expect(u.fn).toEqual([sha('joao')])
    expect(u.ln).toEqual([sha('dasilva')])
    expect(u.ct).toEqual([sha('saopaulo')])
    expect(u.st).toEqual([sha('sp')])
    expect(u.zp).toEqual([sha('01310100')])
    expect(u.country).toEqual([sha('br')])
    expect(u.external_id).toEqual([sha('v1'), sha('ana@x.com')])
    expect(JSON.stringify(p)).not.toContain('ana@x.com')
  })

  it('monta custom_data com valor em unidades, moeda e itens', () => {
    const p = buildPayload({ ...base, valueCents: 12345, currency: 'USD', orderId: 'o1', contentIds: ['p1'], contentName: 'Prod', numItems: 2, sourceUrl: 'https://a/b' }, 'no_ip')
    expect(p).toMatchObject({
      event_name: 'Purchase', event_id: 'ev1', action_source: 'website', event_source_url: 'https://a/b',
      custom_data: { value: 123.45, currency: 'USD', order_id: 'o1', content_ids: ['p1'], content_type: 'product', content_name: 'Prod', num_items: 2 },
    })
  })

  it('sem valor nao ha custom_data; event_time futuro e limitado ao agora', () => {
    const p = buildPayload({ ...base, eventTime: now() + 99999 }, 'no_ip')
    expect(p.custom_data).toBeUndefined()
    expect(p.event_time).toBeLessThanOrEqual(now())
  })

  it('regra de IP', () => {
    const ev = (ip: string) => ({ ...base, ip })
    expect(buildPayload(ev('1.2.3.4'), 'no_ip').user_data).not.toHaveProperty('client_ip_address')
    expect(buildPayload(ev('1.2.3.4'), 'ipv6_fallback_ipv4').user_data).toHaveProperty('client_ip_address', '1.2.3.4')
    expect(buildPayload(ev('1.2.3.4'), 'ipv6_only_no_fallback').user_data).not.toHaveProperty('client_ip_address')
    expect(buildPayload(ev('2001:db8::1'), 'ipv6_only_no_fallback').user_data).toHaveProperty('client_ip_address', '2001:db8::1')
  })
})

describe('fila CAPI', () => {
  beforeEach(async () => { await freshDashboard(); await db.execute(`DELETE FROM capi_queue`) })
  async function pixel(d: string, opts: { token?: string | null; enabled?: number; test?: string } = {}) {
    const id = newId()
    await db.execute({ sql: `INSERT INTO pixels (id, dashboard_id, name, enabled, send_ip_rule) VALUES (?,?,?,?, 'no_ip')`, args: [id, d, 'P', opts.enabled ?? 1] })
    await db.execute({ sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, capi_token, test_code) VALUES (?,?,?,?,?)`, args: [newId(), id, '999', opts.token === undefined ? 'CAPITOKEN' : opts.token, opts.test ?? null] })
    return id
  }
  const queued = async (pixelId: string) => (await db.execute({ sql: `SELECT status, attempts, last_error FROM capi_queue WHERE pixel_id = ?`, args: [pixelId] })).rows

  it('enfileira uma vez por pixel e evento (reenvio ignorado)', async () => {
    const d = await freshDashboard()
    const p = await pixel(d)
    await enqueueCapi(d, p, base)
    await enqueueCapi(d, p, base)
    expect(await queued(p)).toHaveLength(1)
  })

  it('envia para a Graph API com token e codigo de teste e marca como enviado', async () => {
    const d = await freshDashboard()
    const p = await pixel(d, { test: 'TEST123' })
    await enqueueCapi(d, p, { ...base, email: 'a@b.com', valueCents: 1000 })
    const f = stubFetch(() => Response.json({ events_received: 1 }))

    const r = await flushCapiQueue()
    expect(r).toMatchObject({ sent: 1, failed: 0, picked: 1 })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://graph.facebook.com/v21.0/999/events')
    expect(init.method).toBe('POST')
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({ access_token: 'CAPITOKEN', test_event_code: 'TEST123' })
    expect(body.data[0].user_data.em).toEqual([sha('a@b.com')])
    expect((await queued(p))[0].status).toBe('sent')
  })

  it('erro da Meta agenda nova tentativa e guarda a mensagem', async () => {
    const d = await freshDashboard()
    const p = await pixel(d)
    await enqueueCapi(d, p, base)
    stubFetch(() => Response.json({ error: { message: 'Invalid OAuth', code: 190, error_user_msg: 'Token expirado' } }, { status: 400 }))

    const r = await flushCapiQueue()
    expect(r).toMatchObject({ sent: 0, failed: 1 })
    expect(await queued(p)).toMatchObject([{ status: 'pending', attempts: 1, last_error: 'Token expirado' }])
  })

  it('apos a quinta tentativa o evento vira failed', async () => {
    const d = await freshDashboard()
    const p = await pixel(d)
    await enqueueCapi(d, p, base)
    await db.execute({ sql: `UPDATE capi_queue SET attempts = 4 WHERE pixel_id = ?`, args: [p] })
    stubFetch(() => Response.json({ error: { message: 'nope' } }, { status: 400 }))
    await flushCapiQueue()
    expect((await queued(p))[0].status).toBe('failed')
  })

  it('pixel desativado ou sem token nao chama a rede', async () => {
    const d = await freshDashboard()
    const off = await pixel(d, { enabled: 0 })
    const noToken = await pixel(d, { token: null })
    await enqueueCapi(d, off, base)
    await enqueueCapi(d, noToken, { ...base, eventId: 'ev2' })
    const f = stubFetch(() => Response.json({}))

    const r = await flushCapiQueue()
    expect(f).not.toHaveBeenCalled()
    expect(r.failed).toBe(2)
    expect((await queued(off))[0].last_error).toBe('pixel inativo')
    expect((await queued(noToken))[0].last_error).toContain('sem token')
  })
})
