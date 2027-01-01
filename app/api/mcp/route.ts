import { NextRequest, NextResponse } from 'next/server'
import { handleRpc } from '@/lib/mcp/mcp'
import { baseUrl, bearerAuth } from '@/lib/mcp/mcp-oauth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Servidor MCP (Streamable HTTP, sem sessao). Sem token valido, aponta para o OAuth. */
export async function POST(req: NextRequest) {
  const ctx = await bearerAuth(req)
  if (!ctx) {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Conecte o ScaleTrack para continuar.' } }, {
      status: 401,
      headers: { 'WWW-Authenticate': `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource/api/mcp", scope="read"` },
    })
  }
  let body: any
  try {
    const text = await req.text()
    if (text.length > 256 * 1024) return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Requisição grande demais' } }, { status: 413 })
    body = JSON.parse(text)
  } catch {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }, { status: 400 })
  }
  if (Array.isArray(body) && body.length > 10) {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'No máximo 10 mensagens por lote' } }, { status: 400 })
  }
  const replies = (await Promise.all((Array.isArray(body) ? body : [body]).map((m) => handleRpc(ctx, m)))).filter(Boolean)
  if (!replies.length) return new NextResponse(null, { status: 202 })
  return NextResponse.json(Array.isArray(body) ? replies : replies[0])
}

/** Sem fluxo de eventos do servidor: o cliente usa so POST. */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
export const DELETE = GET
