import { db, initDb } from './db'

const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 8

/*
 * Tentativas erradas ficam no banco: na Vercel cada instancia tem a propria memoria,
 * e um limite so em memoria zerava a cada servidor novo.
 */

// So cabecalhos que a Vercel sobrescreve: um que o visitante possa inventar anularia o limite.
export function loginRateLimitKey(headers: Headers) {
  return (
    headers.get('x-vercel-forwarded-for') ||
    headers.get('x-real-ip') ||
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  )
}

export async function isLoginRateLimited(key: string, now = Date.now()) {
  await initDb()
  const r: any = (await db.execute({ sql: `SELECT count, reset_at FROM login_attempts WHERE key = ?`, args: [key] })).rows[0]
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
