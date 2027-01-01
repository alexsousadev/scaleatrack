import { NextRequest, NextResponse } from 'next/server'
import { sameText } from './auth-token'

/** So pelo cabecalho: segredo na URL fica gravado nos registros de acesso. A Vercel manda "Authorization: Bearer". */
export function hasCronSecret(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  const got = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || req.headers.get('x-cron-secret') || ''
  return !!cronSecret && sameText(got, cronSecret)
}

export function requireCronSecret(req: NextRequest) {
  return hasCronSecret(req) ? null : NextResponse.json({ error: 'nao autorizado' }, { status: 401 })
}
