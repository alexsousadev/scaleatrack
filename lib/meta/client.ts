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

function apiError(json: any, status: number) {
  const e = json?.error
  return new MetaApiError(e?.message || `HTTP ${status}`, {
    status,
    code: e?.code,
    subcode: e?.error_subcode,
    fbtraceId: e?.fbtrace_id,
    userMessage: e?.error_user_msg,
    userTitle: e?.error_user_title,
    isTransient: Boolean(e?.is_transient),
  })
}

/** Maior uso (%) dos limites informados pela Meta nos cabecalhos da ultima hora de chamadas. */
const usage = { pct: 0, at: 0 }
const regainAt = new Map<string, number>()
const USAGE_TTL_MS = 60_000

export const metaUsagePct = () => (Date.now() - usage.at < USAGE_TTL_MS ? usage.pct : 0)
export const metaUnderPressure = () => metaUsagePct() >= 80

/** Quando a Meta liberou de novo a conta (ms), se ela bloqueou desde a ultima leitura. */
export function takeRegainAt(accountId: string) {
  const at = regainAt.get(accountId)
  regainAt.delete(accountId)
  return at
}

function header(v: string | null): any {
  try { return v ? JSON.parse(v) : null } catch { return null }
}

function trackUsage(headers: Headers, url: string | URL) {
  const pcts: number[] = []
  const grab = (o: any) => { for (const k of ['call_count', 'total_cputime', 'total_time', 'acc_id_util_pct']) if (Number.isFinite(Number(o?.[k]))) pcts.push(Number(o[k])) }
  grab(header(headers.get('x-app-usage')))
  grab(header(headers.get('x-ad-account-usage')))
  let regain = 0
  const buc = header(headers.get('x-business-use-case-usage'))
  for (const list of Object.values<any>(buc || {})) for (const e of Array.isArray(list) ? list : []) {
    grab(e)
    regain = Math.max(regain, Number(e?.estimated_time_to_regain_access) || 0)
  }
  if (pcts.length) { usage.pct = Math.max(...pcts); usage.at = Date.now() }
  const account = String(url).match(/act_(\d+)/)?.[1]
  if (account && regain > 0) regainAt.set(account, Date.now() + regain * 60_000)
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
      if (res.headers) trackUsage(res.headers, url)
      const json: any = await res.json().catch(() => null)
      if (res.ok && json && !json.error) return json as T
      err = apiError(json, res.status)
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

export type MetaBatchRequest = { method?: 'GET'; relative_url: string }
export type MetaBatchResult<T> = { data: T; error?: undefined } | { data?: undefined; error: MetaApiError }

/**
 * Ate 50 consultas em uma chamada (POST /?batch=). Cada resposta volta no lugar do pedido:
 * erro de uma sub-consulta vira MetaApiError so dela. paging.next das respostas continua pela Graph normal.
 */
export async function metaBatch<T = unknown>(accessToken: string, requests: MetaBatchRequest[], init: Pick<MetaRequestInit, 'sleep' | 'timeoutMs'> = {}): Promise<MetaBatchResult<T>[]> {
  const out: MetaBatchResult<T>[] = []
  for (let i = 0; i < requests.length; i += 50) {
    const chunk = requests.slice(i, i + 50)
    const body = new URLSearchParams({ access_token: accessToken, batch: JSON.stringify(chunk.map((r) => ({ method: r.method || 'GET', relative_url: r.relative_url }))) })
    const res = await metaRequest<({ code: number; body: string } | null)[]>(GRAPH, { method: 'POST', body, ...init })
    if (!Array.isArray(res)) throw new MetaApiError('Resposta de batch invalida da Meta')
    for (let j = 0; j < chunk.length; j++) {
      const sub = res[j]
      let json: any = null
      try { json = sub?.body ? JSON.parse(sub.body) : null } catch {}
      if (sub && sub.code >= 200 && sub.code < 300 && json && !json.error) out.push({ data: json as T })
      else out.push({ error: sub ? apiError(json, sub.code) : new MetaApiError('Sub-requisicao do batch sem resposta', { isTransient: true }) })
    }
  }
  return out
}
