import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { countApiTokens, deleteApiToken, insertApiToken, listApiTokens, setApiTokenCurrency } from '@/lib/repo/integrations'
import { integrationPlatform } from '@/lib/orders/integration-platform'
import { integrationUrl } from '@/lib/orders/integration-url'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function maskToken(token: string) {
  if (!token) return ''
  return `${token.slice(0, 3)}****${token.slice(-6)}`
}

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const rows = await listApiTokens(dashboardId)
  return NextResponse.json({
    tokens: rows.map((t) => ({ ...t, platform: integrationPlatform(t.platform, t.name), token: maskToken(String(t.token || '')), url: integrationUrl(req, integrationPlatform(t.platform, t.name), String(t.token)) })),
  })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), name: z.any().optional(), platform: z.any().optional() }) }, async ({ req, body }) => {
  const { dashboardId, name, platform } = body
  await initDb()
  if ((await countApiTokens(dashboardId)) >= 20) {
    return NextResponse.json({ error: 'Limite de 20 URLs atingido. Exclua uma que não usa mais.' }, { status: 400 })
  }
  const token = `lt_${newId()}${newId()}`
  const id = newId()
  await insertApiToken(id, dashboardId, name || 'Token API', integrationPlatform(platform), token)
  return NextResponse.json({ id, token, url: integrationUrl(req, integrationPlatform(platform), token) })
})

const CURRENCIES = ['BRL', 'USD', 'EUR']

/** Moeda da conexao, para plataformas que nao informam no webhook. Vale para as proximas vendas. */
export const PATCH = route({ auth: 'panel', body: z.looseObject({ id: z.any().optional(), currency: z.any().optional() }) }, async ({ body }) => {
  const { id, currency } = body
  if (!CURRENCIES.includes(currency)) return NextResponse.json({ error: 'Moeda inválida.' }, { status: 400 })
  await initDb()
  await setApiTokenCurrency(String(id || ''), currency)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const id = req.nextUrl.searchParams.get('id') || ''
  await initDb()
  await deleteApiToken(id)
  return NextResponse.json({ ok: true })
})
