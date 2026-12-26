import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { adAccountExists, copiableAccounts, copyAdAccount, listAdAccounts, setAccountSpendConfig, setAdAccountEnabled, setBillingThreshold } from '@/lib/repo/integrations'
import { liveAccounts } from '@/lib/offers/offers'
import { importMetaToken, metaOAuthConfigured } from '@/lib/meta/meta-oauth'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [r, live] = await Promise.all([listAdAccounts(dashboardId), liveAccounts(dashboardId)])
  return NextResponse.json({ oauth: metaOAuthConfigured(), accounts: r.map((a) => ({ ...a, offers: live[String(a.account_id)]?.offers ?? [] })) })
})

/** Conecta um token e importa as contas de anuncio dele. */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), accessToken: z.any().optional(), profileName: z.any().optional(), copyFrom: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, accessToken, profileName, copyFrom } = body
  // Operacao nova aproveita a conexao de outra, sem colar o token de novo. Entra tudo desligado.
  if (copyFrom) {
    await initDb()
    const rows = await copiableAccounts(copyFrom)
    for (const a of rows) await copyAdAccount(newId(), dashboardId, a)
    return NextResponse.json({ imported: rows.length })
  }
  const token = String(accessToken || process.env.META_ACCESS_TOKEN || '').trim()
  if (!token) return NextResponse.json({ error: 'token da Meta ausente' }, { status: 400 })
  return NextResponse.json(await importMetaToken(dashboardId, token, profileName))
})

/** Liga/desliga a conta, define moeda e imposto do gasto ou define o limite de faturamento (threshold). */
export const PATCH = route({ auth: 'panel', body: z.looseObject({ id: z.any().optional(), enabled: z.any().optional(), billingThresholdCents: z.any().optional(), spendCurrency: z.any().optional(), taxPercent: z.any().optional() }) }, async ({ body }) => {
  const { id, enabled, billingThresholdCents, spendCurrency, taxPercent } = body
  await initDb()
  if (!(await adAccountExists(id))) return NextResponse.json({ error: 'conta nao encontrada' }, { status: 404 })
  if (spendCurrency !== undefined || taxPercent !== undefined) {
    const currency = String(spendCurrency ?? '').toUpperCase(), tax = Number(taxPercent ?? 0)
    if (!/^[A-Z]{3}$/.test(currency) || !(tax >= 0 && tax <= 100)) return NextResponse.json({ error: 'Moeda ou imposto inválido.' }, { status: 400 })
    // Mudou: a versao zerada faz a proxima sincronizacao refazer os 90 dias.
    await setAccountSpendConfig(id, currency, tax)
  }
  if (enabled !== undefined) await setAdAccountEnabled(id, !!enabled)
  if (billingThresholdCents !== undefined) await setBillingThreshold(id, Number(billingThresholdCents) || 0)
  return NextResponse.json({ ok: true })
})
