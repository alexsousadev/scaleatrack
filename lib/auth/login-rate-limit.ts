import { db, initDb } from '../db'
import { typedRows, type DbRow } from '../db/query'

const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 8

/*
 * Tentativas erradas ficam no banco: na Vercel cada instancia tem a propria memoria,
 * e um limite so em memoria zerava a cada servidor novo.
 */

// CLIENT_IP_HEADER so deve nomear um cabecalho que a plataforma sobrescreve (ex.: x-vercel-forwarded-for na Vercel):
// um que o visitante possa inventar anularia o limite. Vazio = usa o fim do X-Forwarded-For.
export function loginRateLimitKey(headers: Headers) {
  return (
    (process.env.CLIENT_IP_HEADER?.trim() ? headers.get(process.env.CLIENT_IP_HEADER.trim()) : null) ||
    // Hostinger: o proxy reverso ACRESCENTA o IP real no fim do X-Forwarded-For; o comeco o visitante inventa.
    headers.get('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean).pop() ||
    headers.get('x-real-ip') ||
    'unknown'
  )
}

export async function isLoginRateLimited(key: string, now = Date.now()) {
  await initDb()
  const r = typedRows<DbRow>(await db.execute({ sql: `SELECT count, reset_at FROM login_attempts WHERE key = ?`, args: [key] }))[0]
  return !!r && Number(r.reset_at) > now && Number(r.count) >= MAX_ATTEMPTS
}

export async function recordFailedLogin(key: string, now = Date.now()) {
  await initDb()
  await db.batch([
    { sql: `DELETE FROM login_attempts WHERE reset_at <= ?`, args: [now] },
    {
      sql: `INSERT INTO login_attempts (key, count, reset_at) VALUES (?, 1, ?)
            ON CONFLICT (key) DO UPDATE SET count = count + 1`,
      args: [key, now + WINDOW_MS],
    },
  ], 'write')
}

export async function clearFailedLogins(key: string) {
  await initDb()
  await db.execute({ sql: `DELETE FROM login_attempts WHERE key = ?`, args: [key] })
}

/** Limite generico por chave (mesma tabela): conta a chamada e diz se passou do teto na janela. */
export async function hitRateLimit(key: string, max: number, windowMs: number, now = Date.now()) {
  await initDb()
  await db.batch([
    { sql: `DELETE FROM login_attempts WHERE reset_at <= ?`, args: [now] },
    {
      sql: `INSERT INTO login_attempts (key, count, reset_at) VALUES (?, 1, ?)
            ON CONFLICT (key) DO UPDATE SET count = count + 1`,
      args: [key, now + windowMs],
    },
  ], 'write')
  const r = typedRows<DbRow>(await db.execute({ sql: `SELECT count FROM login_attempts WHERE key = ?`, args: [key] }))[0]
  return Number(r?.count || 0) > max
}
