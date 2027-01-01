import { NextRequest, NextResponse } from 'next/server'
import { createSession, SESSION_COOKIE, SESSION_DAYS, sameText } from '@/lib/auth/auth-token'
import { clearFailedLogins, isLoginRateLimited, loginRateLimitKey, recordFailedLogin } from '@/lib/auth/login-rate-limit'

export async function POST(req: NextRequest) {
  const expectedPassword = process.env.PANEL_PASSWORD
  if (!expectedPassword) {
    return NextResponse.json({ ok: false, error: 'autenticacao nao configurada' }, { status: 503 })
  }

  const rateLimitKey = loginRateLimitKey(req.headers)
  if (await isLoginRateLimited(rateLimitKey)) {
    return NextResponse.json({ ok: false, error: 'muitas tentativas' }, { status: 429 })
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  const password = String(body?.password || '').slice(0, 500)
  if (!sameText(password, expectedPassword)) {
    await recordFailedLogin(rateLimitKey)
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  await clearFailedLogins(rateLimitKey)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, (await createSession())!, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  })
  return res
}
