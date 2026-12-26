const TTL_MS = Math.max(0, Number(process.env.SUMMARY_CACHE_SECONDS ?? 12)) * 1000
const MAX = 300
const cache = new Map<string, { until: number; value: Promise<unknown> }>()

export function cachedSummary<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (!TTL_MS) return load()
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && hit.until > now) return hit.value as Promise<T>
  if (cache.size >= MAX) {
    for (const [k, v] of cache) if (v.until <= now) cache.delete(k)
    if (cache.size >= MAX) cache.delete(cache.keys().next().value as string)
  }
  const value = load()
  const entry = { until: now + TTL_MS, value }
  cache.set(key, entry)
  value.catch(() => { if (cache.get(key) === entry) cache.delete(key) })
  return value
}

/** Chamar depois de gravar pedido, gasto, custo ou vinculo: o proximo getSummary recalcula. */
export function invalidateSummaries() {
  cache.clear()
}
