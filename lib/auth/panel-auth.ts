import { cookies } from 'next/headers'
import { SESSION_COOKIE, validSession } from './auth-token'

/**
 * Segunda camada de autorizacao: o proxy.ts ja barra quem nao tem sessao, mas cada rota privada
 * confere de novo. Retorna a resposta de erro, ou null quando a sessao e valida.
 */
export async function panelGuard(): Promise<Response | null> {
  if (!process.env.PANEL_PASSWORD) return Response.json({ error: 'autenticacao nao configurada' }, { status: 503 })
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (await validSession(token)) return null
  return Response.json({ error: 'nao autorizado' }, { status: 401 })
}
