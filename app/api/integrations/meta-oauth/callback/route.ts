import { panelGuard } from '@/lib/auth/panel-auth'
import { errMessage } from '@/lib/errors'
import { NextRequest, NextResponse } from 'next/server'
import { exchangeCode, importMetaToken, metaRedirectUri, readState } from '@/lib/meta/meta-oauth'
import { parseBase } from '@/lib/orders/integration-url'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Volta do Facebook: troca o codigo por token longo e importa as contas. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  const q = req.nextUrl.searchParams
  const base = (parseBase(process.env.APP_URL) || parseBase(req.nextUrl.origin))!.origin
  const back = (params: Record<string, string>) => {
    const u = new URL('/integracoes', base)
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
    const res = NextResponse.redirect(u)
    res.cookies.delete({ name: 'meta_oauth', path: '/api/integrations/meta-oauth' })
    return res
  }
  if (q.get('error')) return back({ meta: 'erro', msg: q.get('error_description') || 'Conexão cancelada no Facebook.' })
  const dashboardId = readState(q.get('state') || '', req.cookies.get('meta_oauth')?.value)
  if (!dashboardId) return back({ meta: 'erro', msg: 'Sessão de conexão expirada. Tente de novo.' })
  try {
    const token = await exchangeCode(q.get('code') || '', metaRedirectUri(req))
    const r = await importMetaToken(dashboardId, token)
    return back({ meta: 'ok', n: String(r.imported), r: String(r.refreshed), exp: r.expiresAt || '' })
  } catch (e) {
    return back({ meta: 'erro', msg: String(errMessage(e) || 'Falha ao conectar.').slice(0, 300) })
  }
}
