import { NextRequest, NextResponse } from 'next/server'
import { registerClient, validRedirect } from '@/lib/mcp/mcp-oauth'
import { hitRateLimit, loginRateLimitKey } from '@/lib/auth/login-rate-limit'

export const runtime = 'nodejs'

/** Registro dinamico de cliente (RFC 7591): o Claude e o ChatGPT se cadastram sozinhos. */
export async function POST(req: NextRequest) {
  // Rota publica (RFC 7591): teto por IP e por tamanho para nao encher o banco.
  if (await hitRateLimit(`mcp-register:${loginRateLimitKey(req.headers)}`, 10, 60 * 60e3)) {
    return NextResponse.json({ error: 'too_many_requests' }, { status: 429 })
  }
  const text = await req.text()
  if (text.length > 4096) return NextResponse.json({ error: 'invalid_client_metadata', error_description: 'Corpo grande demais.' }, { status: 413 })
  let body: any = {}
  try { body = JSON.parse(text) } catch { body = {} }
  const uris: string[] = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : []
  if (!uris.length || uris.length > 10 || uris.some((u) => u.length > 512) || !uris.every(validRedirect)) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris precisa ser https (ou http em localhost).' }, { status: 400 })
  }
  const name = String(body.client_name || 'IA')
  const id = await registerClient(name, uris)
  return NextResponse.json({
    client_id: id, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(Date.now() / 1000),
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, { status: 201 })
}
