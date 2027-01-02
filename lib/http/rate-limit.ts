import { loginRateLimitKey } from '../auth/login-rate-limit'

/** IP do cliente usando a mesma regra confiavel do login; null quando ausente. */
export function clientIp(headers: Headers): string | null {
  const key = loginRateLimitKey(headers)
  return key === 'unknown' ? null : key
}

/** Limite em memoria com teto rigido de chaves (evita crescimento ilimitado e varredura O(N^2)). */
export function createMemoryRateLimiter(maxPerWindow: number, windowMs = 60_000, maxKeys = 5000) {
  const hits = new Map<string, { count: number; reset: number }>()
  let lastSweep = 0

  return function isLimited(key: string, now = Date.now()): boolean {
    const existing = hits.get(key)
    if (existing && existing.reset > now) {
      return ++existing.count > maxPerWindow
    }

    if (hits.size >= maxKeys) {
      if (now - lastSweep >= 5000) {
        lastSweep = now
        for (const [k, v] of hits) {
          if (v.reset <= now) hits.delete(k)
        }
      }
      if (!hits.has(key) && hits.size >= maxKeys) {
        const oldest = hits.keys().next().value
        if (oldest !== undefined) hits.delete(oldest)
      }
    }

    hits.delete(key)
    hits.set(key, { count: 1, reset: now + windowMs })
    return false
  }
}
