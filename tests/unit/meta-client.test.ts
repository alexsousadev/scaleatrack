import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaApiError, metaRequest } from '@/lib/meta/client'
import { stubFetch } from './helpers'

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
    const e = await metaRequest('https://x/y', { sleep }).catch((x) => x)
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
    const e = await metaRequest('https://x/y', { timeoutMs: 20, attempts: 1 }).catch((x) => x)
    expect(e).toBeInstanceOf(MetaApiError)
    expect(e.network).toBe(true)
  })

  it('a mensagem de erro nao vaza a URL com o token', async () => {
    stubFetch(() => { throw new Error('boom') })
    const e = await metaRequest('https://x/y?access_token=SEGREDO', { attempts: 1 }).catch((x) => x)
    expect(e.message).not.toContain('SEGREDO')
  })
})
