import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { clientLabel, createCode, getClient } from '@/lib/mcp/mcp-oauth'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Confere o pedido da tela "Permitir" (GET) e, ao aceitar, gera o codigo e devolve para onde voltar (POST). Exige login do painel. */
async function check(q: Record<string, string>) {
  if (q.response_type !== 'code') return { error: 'Pedido inválido: response_type precisa ser code.' }
  if (!q.code_challenge || (q.code_challenge_method && q.code_challenge_method !== 'S256')) return { error: 'Pedido inválido: falta PKCE (S256).' }
  const client = await getClient(q.client_id || '')
  if (!client) return { error: 'Esta IA não está registrada. Remova o conector e adicione de novo.' }
  const redirect = q.redirect_uri || (client.redirectUris.length === 1 ? client.redirectUris[0] : '')
  if (!client.redirectUris.includes(redirect)) return { error: 'Endereço de retorno não confere com o registrado.' }
  return { client, redirect, name: clientLabel(client.name, redirect) }
}

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const r = await check(Object.fromEntries(req.nextUrl.searchParams))
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json({ name: r.name, host: new URL(r.redirect).host })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { query, dashboardId, allow } = await req.json()
    const q: Record<string, string> = Object.fromEntries(new URLSearchParams(String(query || '')))
    const r = await check(q)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
    const back = new URL(r.redirect)
    if (q.state) back.searchParams.set('state', q.state)
    if (!allow) {
      back.searchParams.set('error', 'access_denied')
      return NextResponse.json({ redirect: back.href })
    }
    if (!dashboardId || !(await dashboardExists(String(dashboardId)))) return NextResponse.json({ error: 'Painel não encontrado.' }, { status: 400 })
    back.searchParams.set('code', await createCode(r.client.id, String(dashboardId), r.redirect, q.code_challenge))
    return NextResponse.json({ redirect: back.href })
  } catch (e) {
    return errorResponse(e)
  }
}
