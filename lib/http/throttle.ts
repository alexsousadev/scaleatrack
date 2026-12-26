const last = new Map<string, number>()

/** Roda fn no maximo 1x por intervalo por processo; chamadas antes disso viram no-op (false). */
export function throttled(key: string, everyMs: number, fn: () => unknown, now = Date.now()) {
  if (now - (last.get(key) ?? -Infinity) < everyMs) return false
  last.set(key, now)
  void Promise.resolve().then(fn).catch((e) => console.warn(`${key}:`, e?.message))
  return true
}
