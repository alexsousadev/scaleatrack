import { NextResponse } from 'next/server'
import { makeState, metaAuthUrl, metaOAuthConfigured, metaRedirectUri } from '@/lib/meta/meta-oauth'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Manda para a tela de permissoes do Facebook. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  if (!dashboardId) return NextResponse.json({ error: 'dashboardId ausente' }, { status: 400 })
  if (!metaOAuthConfigured()) return NextResponse.json({ error: 'Configure META_APP_ID e META_APP_SECRET no servidor.' }, { status: 503 })
  const { state, nonce } = makeState(dashboardId)
  const res = NextResponse.redirect(metaAuthUrl(metaRedirectUri(req), state))
  res.cookies.set('meta_oauth', nonce, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/integrations/meta-oauth', maxAge: 600 })
  return res
})
