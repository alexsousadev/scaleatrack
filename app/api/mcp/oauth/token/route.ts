import { NextRequest, NextResponse } from 'next/server'
import { errMessage } from '@/lib/errors'
import { OAuthError, exchangeCode, refreshToken } from '@/lib/mcp/mcp-oauth'

export const runtime = 'nodejs'

async function params(req: NextRequest): Promise<Record<string, string>> {
  const type = req.headers.get('content-type') || ''
  if (type.includes('application/json')) return Object.fromEntries(Object.entries(await req.json().catch(() => ({}))).map(([k, v]) => [k, String(v)]))
  return Object.fromEntries(new URLSearchParams(await req.text()))
}

export async function POST(req: NextRequest) {
  const p = await params(req)
  const headers = { 'Cache-Control': 'no-store' }
  try {
    if (p.grant_type === 'authorization_code') {
      if (!p.code || !p.code_verifier || !p.client_id || !p.redirect_uri) throw new OAuthError('invalid_request', 'Faltam code, code_verifier, client_id ou redirect_uri.')
      return NextResponse.json(await exchangeCode({ code: p.code, clientId: p.client_id, redirectUri: p.redirect_uri, verifier: p.code_verifier }), { headers })
    }
    if (p.grant_type === 'refresh_token') {
      if (!p.refresh_token || !p.client_id) throw new OAuthError('invalid_request', 'Faltam refresh_token ou client_id.')
      return NextResponse.json(await refreshToken(p.refresh_token, p.client_id), { headers })
    }
    throw new OAuthError('unsupported_grant_type', 'Use authorization_code ou refresh_token.')
  } catch (e) {
    const code = e instanceof OAuthError ? e.code : 'server_error'
    if (code === 'server_error') console.error('[mcp/oauth/token]', e)
    return NextResponse.json({ error: code, error_description: code === 'server_error' ? 'erro interno' : errMessage(e) }, { status: code === 'server_error' ? 500 : 400, headers })
  }
}
