import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaApiError, metaBatch, metaRequest, metaUnderPressure, takeRegainAt } from '@/lib/meta/client'
import { rejection, stubFetch } from './helpers'

const sleeps: number[] = []
const sleep = async (ms: number) => { sleeps.push(ms) }
const err = (status: number, error: Record<string, unknown> = { message: 'x' }) => Response.json({ error }, { status })

afterEach(() => { vi.unstubAllGlobals(); sleeps.length = 0 })

describe('metaRequest', () => {
  it('devolve o JSON em 200', async () => {
    stubFetch(() => Response.json({ ok: 1 }))
    expect(await metaRequest('https://x/y')).toEqual({ ok: 1 })
  })

  it('repete 429 e 5xx em GET com espera crescente', async () => {
    const f = stubFetch(() => (f.mock.calls.length === 1 ? err(429) : f.mock.calls.length === 2 ? err(503) : Response.json({ ok: 1 })))
    expect(await metaRequest('https://x/y', { sleep })).toEqual({ ok: 1 })
    expect(f).toHaveBeenCalledTimes(3)
    expect(sleeps).toEqual([1000, 2000])
  })

  it('desiste depois das tentativas e lanca MetaApiError com os campos da Meta', async () => {
    const f = stubFetch(() => err(500, { message: 'down', code: 2, error_subcode: 9, fbtrace_id: 'T', error_user_msg: 'tente depois', is_transient: true }))
    const e = await rejection(metaRequest('https://x/y', { sleep }))
    expect(e).toBeInstanceOf(MetaApiError)
    expect(e).toMatchObject({ status: 500, code: 2, subcode: 9, fbtraceId: 'T', userMessage: 'tente depois', isTransient: true, message: 'down' })
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('nao repete erro permanente (400) nem POST em 5xx', async () => {
    const f = stubFetch(() => err(400, { message: 'bad', code: 100 }))
    await expect(metaRequest('https://x/y', { sleep })).rejects.toMatchObject({ status: 400, code: 100 })
    expect(f).toHaveBeenCalledTimes(1)

    const p = stubFetch(() => err(500))
    await expect(metaRequest('https://x/y', { method: 'POST', body: new URLSearchParams(), sleep })).rejects.toMatchObject({ status: 500 })
    expect(p).toHaveBeenCalledTimes(1)
  })

  it('POST repete limite de taxa (codigo 613)', async () => {
    const f = stubFetch(() => (f.mock.calls.length < 2 ? err(400, { code: 613, message: 'rate' }) : Response.json({ id: '1' })))
    expect(await metaRequest('https://x/y', { method: 'POST', body: new URLSearchParams(), sleep })).toEqual({ id: '1' })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('estouro do timeout vira MetaApiError de rede', async () => {
    stubFetch((_url, init) => new Promise<Response>((_, reject) => {
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
    }))
    const e = await rejection(metaRequest('https://x/y', { timeoutMs: 20, attempts: 1 }))
    expect(e).toBeInstanceOf(MetaApiError)
    expect(e.network).toBe(true)
  })

  it('a mensagem de erro nao vaza a URL com o token', async () => {
    stubFetch(() => { throw new Error('boom') })
    const e = await rejection(metaRequest('https://x/y?access_token=SEGREDO', { attempts: 1 }))
    expect(e.message).not.toContain('SEGREDO')
  })
})

describe('metaBatch', () => {
  const sub = (code: number, body: unknown) => ({ code, body: JSON.stringify(body) })

  it('envia um POST com o batch e devolve cada sub-resposta no lugar, com erro por item', async () => {
    const f = stubFetch(() => Response.json([sub(200, { data: [1] }), sub(400, { error: { message: 'Sem acesso', code: 200 } }), null]))
    const r = await metaBatch<{ data: number[] }>('tok', [{ relative_url: 'a' }, { relative_url: 'b' }, { relative_url: 'c' }])
    expect(f).toHaveBeenCalledTimes(1)
    const [url, init] = f.mock.calls[0]
    expect(String(url)).toBe('https://graph.facebook.com/v21.0')
    expect(init?.method).toBe('POST')
    const body = new URLSearchParams(String(init?.body))
    expect(body.get('access_token')).toBe('tok')
    expect(JSON.parse(body.get('batch')!)).toEqual([{ method: 'GET', relative_url: 'a' }, { method: 'GET', relative_url: 'b' }, { method: 'GET', relative_url: 'c' }])
    expect(r[0].data).toEqual({ data: [1] })
    expect(r[1].error).toBeInstanceOf(MetaApiError)
    expect(r[1].error?.code).toBe(200)
    expect(r[1].error?.message).toBe('Sem acesso')
    expect(r[2].error).toBeInstanceOf(MetaApiError)
  })

  it('divide em chamadas de ate 50 sub-requisicoes', async () => {
    const f = stubFetch((_u, init) => Response.json(JSON.parse(new URLSearchParams(String(init?.body)).get('batch')!).map(() => sub(200, { data: [] }))))
    const r = await metaBatch('tok', Array.from({ length: 120 }, (_, i) => ({ relative_url: `r${i}` })))
    expect(f).toHaveBeenCalledTimes(3)
    expect(r).toHaveLength(120)
  })
})

describe('uso da Meta nos cabecalhos', () => {
  it('acima de 80% sinaliza pressao e guarda o tempo de liberacao da conta', async () => {
    stubFetch(() => Response.json({ ok: 1 }, { headers: {
      'x-app-usage': JSON.stringify({ call_count: 30, total_cputime: 10, total_time: 12 }),
      'x-business-use-case-usage': JSON.stringify({ 1: [{ type: 'ads_insights', call_count: 85, total_cputime: 1, total_time: 1, estimated_time_to_regain_access: 5 }] }),
    } }))
    await metaRequest('https://graph.facebook.com/v21.0/act_777/insights')
    expect(metaUnderPressure()).toBe(true)
    const at = takeRegainAt('777')!
    expect(at).toBeGreaterThan(Date.now() + 4 * 60_000)
    expect(takeRegainAt('777')).toBeUndefined()
  })

  it('x-ad-account-usage tambem conta e uso baixo nao sinaliza pressao', async () => {
    stubFetch(() => Response.json({ ok: 1 }, { headers: { 'x-ad-account-usage': JSON.stringify({ acc_id_util_pct: 12 }) } }))
    await metaRequest('https://graph.facebook.com/v21.0/act_1/insights')
    expect(metaUnderPressure()).toBe(false)
  })
})
