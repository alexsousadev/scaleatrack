const cache = new Map<string, unknown>()
const pending = new Map<string, Promise<any>>()

export function clearCachedJson(prefix?: string) {
  if (!prefix) {
    cache.clear()
    return
  }
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key)
  }
}

/**
 * Entrega na hora a ultima resposta desta URL, se houver, e depois a nova.
 * Voltar a uma tela nao mostra carregamento de novo; o dado se atualiza em seguida.
 */
export async function cachedJson<T = any>(url: string, onData: (data: T, fresh: boolean) => void): Promise<void> {
  if (cache.has(url)) onData(cache.get(url) as T, false)
  let request = pending.get(url)
  if (!request) {
    request = fetch(url).then(async (res) => {
      const j = await res.json().catch(() => null)
      if (!res.ok || !j) throw new Error(j?.error || 'Não foi possível carregar. Tente novamente.')
      cache.delete(url)
      cache.set(url, j)
      if (cache.size > 80) cache.delete(cache.keys().next().value!)
      return j
    }).finally(() => pending.delete(url))
    pending.set(url, request)
  }
  onData(await request, true)
}
