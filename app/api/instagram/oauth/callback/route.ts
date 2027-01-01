import { NextRequest, NextResponse } from 'next/server'
import { panelGuard } from '@/lib/auth/panel-auth'
import { connectProfiles, savePending } from '@/lib/directs/directs'
import { baseUrl, listAccounts, readState, redirectUri } from '@/lib/directs/oauth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Volta do Instagram: troca o codigo pelo token e liga a conta ao perfil. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  const q = req.nextUrl.searchParams
  const back = (params: Record<string, string>) => {
    const res = NextResponse.redirect(`${baseUrl(req.nextUrl.origin)}/organico?${new URLSearchParams(params)}`)
    res.cookies.delete({ name: 'ig_oauth', path: '/api/instagram/oauth' })
    return res
  }
  if (q.get('error')) return back({ ig: 'erro', msg: q.get('error_description') || 'Conexão cancelada no Facebook.' })
  const state = readState(q.get('state') || '', req.cookies.get('ig_oauth')?.value)
  if (!state) return back({ ig: 'erro', msg: 'Sessão de conexão expirada. Tente de novo.' })
  try {
    const missing: string[] = []
    const accounts = await listAccounts(q.get('code') || '', redirectUri(req.nextUrl.origin), missing)
    const aviso: Record<string, string> = missing.length ? { aviso: `O Facebook não liberou: ${missing.join(', ')}.` } : {}
    if (state.profileId) {
      const done = await connectProfiles(state.dashboardId, state.profileId, accounts)
      return back({ ig: 'ok', msg: done.join(', @'), ...aviso })
    }
    await savePending(state.dashboardId, accounts)
    return back({ ig: 'escolher', ...aviso })
  } catch (e) {
    return back({ ig: 'erro', msg: String((e as Error).message || 'Falha ao conectar.').slice(0, 300) })
  }
}
