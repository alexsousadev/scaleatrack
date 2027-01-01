import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { dashboardRowExists, dashboardTzOffset } from '@/lib/repo/dashboards'
import { deleteLaunch, getLaunch, insertLaunchDraft, launchAccounts, offerPixelIds, recentLaunches, runningBudgets, updateLaunchDraft } from '@/lib/repo/launch'
import type { LaunchRecord } from '@/lib/repo/launch'
import { normalizeLaunch } from '@/lib/launch/launch'
import { listOffers } from '@/lib/offers/offer-config'
import { urlParamsTemplate } from '@/lib/tracking/utm'
import { route, z } from '@/lib/http/route'

import { bad } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Contas, ofertas, rascunhos e modelos. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const one = req.nextUrl.searchParams.get('id')
  const shape = (r: LaunchRecord, full: boolean) => {
    const config = normalizeLaunch(JSON.parse(String(r.config)))
    if (!full) config.ads = config.ads.map((a, i) => (i < 3 ? a : { ...a, thumb: undefined }))
    return { id: String(r.id), name: String(r.name), status: String(r.status), config, result: JSON.parse(String(r.result)), updatedAt: String(r.updated_at) }
  }
  if (one) {
    const r = await getLaunch(one, dashboardId)
    return r ? NextResponse.json(shape(r, true)) : bad('Rascunho não encontrado.', 404)
  }
  const [accounts, offers, pixels, rows] = await Promise.all([
    launchAccounts(dashboardId),
    listOffers(dashboardId),
    offerPixelIds(dashboardId),
    recentLaunches(dashboardId),
  ])
  const [active, tzOffset] = await Promise.all([runningBudgets(dashboardId), dashboardTzOffset(dashboardId)])
  return NextResponse.json({
    accounts: accounts.map((a) => ({ id: String(a.id), name: String(a.name), currency: String(a.currency), usable: a.status == null || Number(a.status) === 1, enabled: !!Number(a.enabled) })),
    offers: offers.map((o) => ({ id: o.id, name: o.name, pageUrl: o.pageUrl, pixelId: String(pixels.find((p) => p.offer_id === o.id)?.platform_pixel_id ?? '') })),
    urlTags: urlParamsTemplate('meta'),
    launches: rows.map((r) => shape(r, false)),
    tzOffset,
    activeBudgets: active.map((a) => ({ campaignId: String(a.campaign_id ?? ''), accountId: String(a.account_id), cents: Number(a.cents) || 0 })),
  })
})

/** Cria ou atualiza rascunho/modelo. O que ja comecou a ser enviado nao muda mais. */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional(), template: z.any().optional(), name: z.any().optional(), config: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id, template, name, config } = body
  await initDb()
  if (!(await dashboardRowExists(String(dashboardId || '')))) return bad('Operação não encontrada.', 404)
  const c = normalizeLaunch(config)
  // Modelo guarda a estrutura; arquivos e nome sao de cada campanha.
  const fallbackMessage = c.message.trim() ? c.message : (c.ads.find((a) => a.message?.trim())?.message ?? '')
  const fallbackHeadline = c.headline.trim() ? c.headline : (c.ads.find((a) => a.headline?.trim())?.headline ?? '')
  const data = JSON.stringify(template ? { ...c, name: '', startAt: '', ads: [], message: fallbackMessage, headline: fallbackHeadline } : c)
  const label = String((template ? name : c.name) || '').trim().slice(0, 120) || (template ? '' : 'Sem nome')
  if (!label) return bad('Dê um nome para o modelo.')
  if (id) {
    if (!(await updateLaunchDraft(id, dashboardId, label, data, !!template))) return bad('Esta campanha já começou a ser enviada e não pode mais ser editada. Duplique para mudar.', 409)
    return NextResponse.json({ id })
  }
  const created = newId()
  await insertLaunchDraft(created, dashboardId, label, !!template, data)
  return NextResponse.json({ id: created })
})

/** Tira da lista do painel. Nao apaga nada na Meta. */
export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  await initDb()
  return (await deleteLaunch(q.get('id') || '', q.get('dashboardId') || '')) ? NextResponse.json({ ok: true }) : bad('Não encontrado, ou ainda está sendo enviado.', 409)
})
