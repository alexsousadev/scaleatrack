import { NextRequest, NextResponse } from 'next/server'
import { seal } from '@/lib/auth/secret-box'
import { initDb, newId } from '@/lib/db'
import { deleteWebhook, insertWebhook, listWebhooks, setWebhookCurrency, webhookEventSummary, webhookExists } from '@/lib/repo/integrations'
import { integrationPlatform } from '@/lib/orders/integration-platform'
import { integrationUrl } from '@/lib/orders/integration-url'
import { PLATFORMS, type Platform } from '@/lib/orders/adapters'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const platformIds = new Set(PLATFORMS.map((p) => p.id))

function normalizePlatform(value: unknown): Platform {
  const platform = String(value || 'generic').toLowerCase() as Platform
  return platformIds.has(platform) ? platform : 'generic'
}

/** As variacoes de URL que o gateway pede (afiliado, co-produtor, recorrencia). */
function urlsFor(req: NextRequest, platform: string, id: string) {
  const root = integrationUrl(req, platform, id)
  const urls = [{ title: 'URL padrao', url: root }]
  if (platform === 'kirvano' || platform === 'hotmart' || platform === 'cakto' || platform === 'kiwify') {
    urls.push(
      { title: 'URL para afiliados', url: `${root}?saleType=affiliate` },
      { title: 'URL para co-produtores', url: `${root}?saleType=co-producer` },
      { title: 'URL ignorando recorrencia', url: `${root}?ignoreRecurrence=true` }
    )
  }
  return urls
}

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [r, events] = await Promise.all([
    listWebhooks(dashboardId),
    webhookEventSummary(dashboardId),
  ])
  return NextResponse.json({
    events,
    webhooks: r.map((w) => ({ ...w, platform: integrationPlatform(w.platform, w.name), integrationUrls: urlsFor(req, integrationPlatform(w.platform, w.name), w.id) })),
  })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), name: z.any().optional(), platform: z.any().optional(), secret: z.any().optional() }) }, async ({ req, body }) => {
  const { dashboardId, name, platform, secret } = body
  const normalizedPlatform = normalizePlatform(platform)
  await initDb()
  const id = newId()
  await insertWebhook(id, dashboardId, name || normalizedPlatform, normalizedPlatform, seal(secret || null))
  return NextResponse.json({ id, name: name || normalizedPlatform, platform: normalizedPlatform, integrationUrls: urlsFor(req, normalizedPlatform, id) })
})

const CURRENCIES = ['BRL', 'USD', 'EUR']

/** Moeda da conexao, para plataformas que nao informam no webhook. Vale para as proximas vendas. */
export const PATCH = route({ auth: 'panel', body: z.looseObject({ id: z.any().optional(), currency: z.any().optional() }) }, async ({ body }) => {
  const { id, currency } = body
  if (!CURRENCIES.includes(currency)) return NextResponse.json({ error: 'Moeda inválida.' }, { status: 400 })
  await initDb()
  await setWebhookCurrency(String(id || ''), currency)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const id = req.nextUrl.searchParams.get('id') || ''
  await initDb()
  if (!(await webhookExists(id))) return NextResponse.json({ ok: true })
  await deleteWebhook(id)
  return NextResponse.json({ ok: true })
})
