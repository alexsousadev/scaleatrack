import { db } from './db'

const TTL_MS = Math.max(0, Number(process.env.SUMMARY_CACHE_SECONDS ?? 12)) * 1000
const MAX = 300
const VERSION_KEY = 'orders_version'
// Quanto uma instancia confia na versao lida antes de olhar o banco de novo.
const VERSION_CHECK_MS = 1000

const cache = new Map<string, { until: number; version: string; value: Promise<unknown> }>()
let known = { version: '', at: 0 }

/** Versao dos dados gravada no banco: muda a cada pedido, gasto ou custo, em qualquer processo. */
async function dataVersion(): Promise<string> {
  const now = Date.now()
  if (now - known.at < VERSION_CHECK_MS) return known.version
  try {
    const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [VERSION_KEY] })
    known = { version: String(r.rows[0]?.value ?? ''), at: now }
  } catch {
    known = { version: known.version, at: now }
  }
  return known.version
}

export async function cachedSummary<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (!TTL_MS) return load()
  const version = await dataVersion()
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && hit.until > now && hit.version === version) return hit.value as Promise<T>
  if (cache.size >= MAX) {
    for (const [k, v] of cache) if (v.until <= now) cache.delete(k)
    if (cache.size >= MAX) cache.delete(cache.keys().next().value as string)
  }
  const value = load()
  const entry = { until: now + TTL_MS, version, value }
  cache.set(key, entry)
  value.catch(() => { if (cache.get(key) === entry) cache.delete(key) })
  return value
}

/** Chamar depois de gravar pedido, gasto, custo ou vinculo: o proximo getSummary recalcula, aqui e nos outros processos. */
export function invalidateSummaries() {
  cache.clear()
  known = { version: known.version, at: 0 }
  db.execute({
    sql: `INSERT INTO settings (key, value) VALUES (?, '1') ON CONFLICT (key) DO UPDATE SET value = CAST(settings.value AS INTEGER) + 1`,
    args: [VERSION_KEY],
  }).catch(() => {})
}
