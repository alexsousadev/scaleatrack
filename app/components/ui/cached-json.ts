const cache = new Map<string, unknown>()
const stamps = new Map<string, number>()
const pending = new Map<string, Promise<any>>()

export function clearCachedJson(prefix?: string) {
  if (!prefix) {
    cache.clear()
    stamps.clear()
    return
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) { cache.delete(key); stamps.delete(key) }
  }
}

/**
 * Entrega na hora a ultima resposta desta URL, se houver, e depois a nova.
 * Voltar a uma tela nao mostra carregamento de novo; o dado se atualiza em seguida.
 */
export const DEFAULT_TTL = 12000

/**
 * Resposta recente (dentro de `ttl`, padrao 12s) e entregue como nova, sem chamada de rede:
 * focus, visibilitychange e intervalos nao refazem o que acabou de chegar.
 * `force` ignora o TTL (acao do usuario, mutacao, evento de sincronizacao).
 */
export type CachedJsonOptions = { ttl?: number; force?: boolean }

export async function cachedJson<T = any>(url: string, onData: (data: T, fresh: boolean) => void, opts: CachedJsonOptions = {}): Promise<void> {
  if (cache.has(url)) {
    const recent = !opts.force && Date.now() - (stamps.get(url) ?? 0) < (opts.ttl ?? DEFAULT_TTL)
    onData(cache.get(url) as T, recent)
    if (recent) return
  }
  let request = pending.get(url)
  if (!request) {
    request = fetch(url).then(async (res) => {
      const j = await res.json().catch(() => null)
      if (!res.ok || !j) throw new Error(j?.error || 'Não foi possível carregar. Tente novamente.')
      cache.delete(url)
      cache.set(url, j)
      stamps.set(url, Date.now())
      if (cache.size > 80) { const old = cache.keys().next().value!; cache.delete(old); stamps.delete(old) }
      return j
    }).finally(() => pending.delete(url))
    pending.set(url, request)
  }
  onData(await request, true)
}

/**
 * Atualizacao periodica unificada: intervalo, focus e visibilitychange chamam `run` uma vez so
 * (so com a aba visivel, no maximo uma vez por segundo). Devolve a funcao de limpeza.
 */
export function onRefresh(run: () => void, every = 30000): () => void {
  let last = 0
  const tick = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 1000) return
    last = Date.now()
    run()
  }
  const timer = window.setInterval(tick, every)
  window.addEventListener('focus', tick)
  document.addEventListener('visibilitychange', tick)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', tick)
    document.removeEventListener('visibilitychange', tick)
  }
}
