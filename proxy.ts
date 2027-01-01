import { SESSION_COOKIE, validSession } from './lib/auth/auth-token'
import { NextResponse, type NextRequest } from 'next/server'

function isPublicPath(pathname: string) {
  if (pathname === '/login' || pathname === '/privacidade') return true
  if (pathname === '/t.js') return true
  if (pathname.startsWith('/.well-known/')) return true
  if (pathname === '/manifest.webmanifest' || pathname === '/sw.js') return true
  if (pathname.startsWith('/api/auth/')) return true
  if (pathname.startsWith('/api/collect')) return true
  if (pathname.startsWith('/api/pixel-config')) return true
  if (pathname.startsWith('/api/webhooks/')) return true
  if (pathname.startsWith('/api/cron/')) return true
  // Webhook do Instagram: autentica pela assinatura da Meta.
  if (pathname === '/api/instagram/webhook') return true
  // Video de reel programado: a Meta baixa por um link com chave aleatoria.
  if (pathname.startsWith('/api/reels/video/')) return true
  // MCP e o OAuth dele: autenticam pelo token Bearer (lib/mcp-oauth.ts), nao pela sessao do painel.
  if (pathname === '/api/mcp' || pathname.startsWith('/api/mcp/')) return true
  if (pathname === '/api/recovery/unsubscribe') return true
  if (pathname.startsWith('/pagar/')) return true
  // Link curto dos links rastreados (organico): publico por natureza, so redireciona para o destino salvo.
  if (pathname.startsWith('/l/')) return true
  // Link somente-leitura: o proprio token (hash no banco) autentica.
  if (pathname.startsWith('/compartilhado/')) return true
  return false
}

export async function proxy(request: NextRequest) {
  if (isPublicPath(request.nextUrl.pathname)) return NextResponse.next()

  if (!process.env.PANEL_PASSWORD) {
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'autenticacao nao configurada' }, { status: 503 })
    }

    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (await validSession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next()

  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'nao autorizado' }, { status: 401 })
  }

  const loginUrl = new URL('/login', request.url)
  loginUrl.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search)
  return NextResponse.redirect(loginUrl)
}

export const config = {
  // So pula arquivos estaticos de verdade (por extensao): rota nova com ponto no nome continua protegida.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpe?g|gif|webp|svg|ico|mp3|json|js|css|txt|woff2?|map)$).*)'],
}
