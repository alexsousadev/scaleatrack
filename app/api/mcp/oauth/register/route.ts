import { NextRequest, NextResponse } from 'next/server'
import { registerClient, validRedirect } from '@/lib/mcp-oauth'

export const runtime = 'nodejs'

/** Registro dinamico de cliente (RFC 7591): o Claude e o ChatGPT se cadastram sozinhos. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const uris: string[] = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : []
  if (!uris.length || uris.length > 10 || !uris.every(validRedirect)) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris precisa ser https (ou http em localhost).' }, { status: 400 })
  }
  const name = String(body.client_name || 'IA')
  const id = await registerClient(name, uris)
  return NextResponse.json({
    client_id: id, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(Date.now() / 1000),
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, { status: 201 })
}
