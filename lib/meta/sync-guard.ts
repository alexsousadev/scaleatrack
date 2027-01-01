import { run } from '../db/query'

const inflight = new Map<string, { rank: number; promise: Promise<unknown> }>()
const LOCK_TTL_MS = 5 * 60_000
const POLL_MS = 1000
const WAIT_MS = 15_000

const lockKey = (key: string) => `meta_sync_lock:${key}`

async function acquire(key: string) {
  const now = Date.now()
  const r = await run(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE CAST(settings.value AS INTEGER) < ?`,
    [lockKey(key), String(now + LOCK_TTL_MS), now],
  )
  return r.rowsAffected > 0
}

/**
 * Uma sync por conta por vez. No mesmo processo quem chega junta-se a que esta rodando (se ela for do mesmo peso
 * ou maior); entre processos vale um lock no banco com validade. Sem o lock depois de esperar, devolve null.
 */
export async function singleFlight<T>(key: string, rank: number, fn: () => Promise<T>, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T | null> {
  for (;;) {
    const running = inflight.get(key)
    if (!running) break
    if (running.rank >= rank) return (await running.promise) as T | null
    await running.promise.catch(() => null)
  }
  const promise = (async () => {
    let got = await acquire(key)
    for (let waited = 0; !got && waited < WAIT_MS; waited += POLL_MS) {
      await wait(POLL_MS)
      got = await acquire(key)
    }
    if (!got) return null
    try { return await fn() } finally { await run(`DELETE FROM settings WHERE key = ?`, [lockKey(key)]).catch(() => null) }
  })()
  inflight.set(key, { rank, promise })
  try { return await promise } finally { if (inflight.get(key)?.promise === promise) inflight.delete(key) }
}
