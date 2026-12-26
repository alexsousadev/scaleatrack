import { errMessage } from '../errors'
export const META_API_VERSION = process.env.META_API_VERSION || 'v21.0'
export const GRAPH = `https://graph.facebook.com/${META_API_VERSION}`
export const VIDEO_GRAPH = `https://graph-video.facebook.com/${META_API_VERSION}`

// Limites de taxa da Meta: app (4), usuario (17), pagina (32), conta de anuncios (613) e 80000-80014.
const THROTTLE_CODES = new Set([4, 17, 32, 613])
const isThrottle = (code?: number) => code != null && (THROTTLE_CODES.has(code) || (code >= 80000 && code <= 80014))

export class MetaApiError extends Error {
  status: number
  code?: number
  subcode?: number
  fbtraceId?: string
  userMessage?: string
  userTitle?: string
  isTransient: boolean
  network: boolean

  constructor(message: string, f: Partial<Omit<MetaApiError, keyof Error>> = {}) {
    super(message)
    this.name = 'MetaApiError'
    this.status = f.status ?? 0
    this.code = f.code
    this.subcode = f.subcode
    this.fbtraceId = f.fbtraceId
    this.userMessage = f.userMessage
    this.userTitle = f.userTitle
    this.isTransient = f.isTransient ?? false
    this.network = f.network ?? false
  }

  withMessage(message: string) {
    const e = new MetaApiError(message, this)
    e.cause = this.cause
    return e
  }
}

export type MetaRequestInit = {
  method?: 'GET' | 'POST' | 'DELETE'
  body?: URLSearchParams | FormData | string
  headers?: Record<string, string>
  timeoutMs?: number
  /** Total de tentativas. GET repete falhas temporarias; qualquer metodo repete limite de taxa. */
  attempts?: number
  sleep?: (ms: number) => Promise<void>
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Chamada a Graph API. Devolve o JSON; qualquer falha vira MetaApiError.
 * A mensagem nunca inclui a URL, que carrega o token.
 */
export async function metaRequest<T>(url: string | URL, init: MetaRequestInit = {}): Promise<T> {
  const method = init.method || 'GET'
  const attempts = init.attempts ?? 3
  const sleep = init.sleep || wait
  const idempotent = method === 'GET'

  for (let attempt = 1; ; attempt++) {
    let err: MetaApiError
    try {
      const res = await fetch(url, { method, body: init.body, headers: init.headers, cache: 'no-store', signal: AbortSignal.timeout(init.timeoutMs ?? 30000) })
      const json: any = await res.json().catch(() => null)
      if (res.ok && json && !json.error) return json as T
      const e = json?.error
      err = new MetaApiError(e?.message || `HTTP ${res.status}`, {
        status: res.status,
        code: e?.code,
        subcode: e?.error_subcode,
        fbtraceId: e?.fbtrace_id,
        userMessage: e?.error_user_msg,
        userTitle: e?.error_user_title,
        isTransient: Boolean(e?.is_transient),
      })
    } catch (e) {
      err = new MetaApiError(errMessage(e) || 'falha de rede', { network: true })
      err.cause = e
    }

    const throttled = isThrottle(err.code) || err.status === 429
    const transient = err.network || err.isTransient || err.status >= 500 || [1, 2].includes(err.code as number)
    const retry = isThrottle(err.code) || (idempotent && (throttled || transient))
    if (!retry || attempt >= attempts) throw err
    await sleep(attempt * 1000)
  }
}
