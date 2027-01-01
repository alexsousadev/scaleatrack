import { NextResponse } from 'next/server'
import { dashboardExists, initDb } from '@/lib/db'
import { authorizeUrl, baseUrl, igOAuthConfigured, makeState, redirectUri } from '@/lib/directs/oauth'
import { route } from '@/lib/http/route'
import { profileById } from '@/lib/repo/organic-profiles'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Manda para a tela de permissoes do Instagram. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  const profileId = req.nextUrl.searchParams.get('profileId') || ''
  const back = (msg: string) => NextResponse.redirect(`${baseUrl(req.nextUrl.origin)}/organico?${new URLSearchParams({ ig: 'erro', msg })}`)
  if (!igOAuthConfigured()) return back('Configure IG_APP_ID e IG_APP_SECRET no servidor.')
  await initDb()
  // Sem perfil: importa todas as contas liberadas para a operacao.
  if (profileId ? !(await profileById(dashboardId, profileId)) : !(await dashboardExists(dashboardId))) return back('Perfil não encontrado.')
  const { state, nonce } = makeState(dashboardId, profileId)
  const res = NextResponse.redirect(authorizeUrl(redirectUri(req.nextUrl.origin), state))
  res.cookies.set('ig_oauth', nonce, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/instagram/oauth', maxAge: 600 })
  return res
})
