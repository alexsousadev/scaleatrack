import { seal, secretSuffix } from '@/lib/auth/secret-box'
import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { countStandalonePixels, deletePixel, insertPixel, insertPixelTarget, listPixelTargets, listStandalonePixels, setPixelEnabled, updateOwnedPixelTarget, updatePixel } from '@/lib/repo/pixels'
import { trackingDomainSetting } from '@/lib/repo/integrations'
import { route, z } from '@/lib/http/route'

const validPixelId = (v: unknown) => /^\d{10,20}$/.test(String(v ?? '').trim())

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [pixels, domain] = await Promise.all([listStandalonePixels(dashboardId), trackingDomainSetting(dashboardId)])
  const out = []
  for (const p of pixels) {
    const targets = (await listPixelTargets(p.id)).map(({ capi_token, ...rest }) => ({ ...rest, capi_token_suffix: secretSuffix(capi_token, 6) }))
    out.push({ ...p, targets }) // capi_token nunca sai daqui
  }
  return NextResponse.json({ pixels: out, trackingDomain: domain })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ allowedDomain: z.any(), atcDetectionType: z.any(), atcDetectionValue: z.any(), browserPixel: z.any(), dashboardId: z.any(), icDetectionType: z.any(), icDetectionValue: z.any(), leadDetectionValue: z.any(), name: z.any(), sendAddToCart: z.any(), sendInitiateCheckout: z.any(), sendIpRule: z.any(), sendLead: z.any(), sendPageView: z.any(), sendPurchaseType: z.any(), sendValueType: z.any(), targets: z.any(), type: z.any() }) }, async ({ body }) => {
  const b = body
  await initDb()
  if ((await countStandalonePixels(b.dashboardId)) >= 5) {
    return NextResponse.json({ error: 'limite de 5 pixels atingido' }, { status: 400 })
  }
  const id = newId()
  await insertPixel(id, b.dashboardId, b)
  for (const t of b.targets || []) {
    if (!validPixelId(t.platformPixelId)) return NextResponse.json({ error: 'O ID do pixel tem só números (10 a 20 dígitos).' }, { status: 400 })
  }
  for (const t of b.targets || []) {
    await insertPixelTarget(newId(), id, String(t.platformPixelId), t.name ?? null, seal(t.capiToken ?? null), t.testCode ?? null)
  }
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ allowedDomain: z.any(), atcDetectionType: z.any(), atcDetectionValue: z.any(), browserPixel: z.any(), enabled: z.any(), icDetectionType: z.any(), icDetectionValue: z.any(), id: z.any(), leadDetectionValue: z.any(), name: z.any(), sendAddToCart: z.any(), sendInitiateCheckout: z.any(), sendIpRule: z.any(), sendLead: z.any(), sendPageView: z.any(), sendPurchaseType: z.any(), sendValueType: z.any(), targets: z.any() }) }, async ({ body }) => {
  const b = body
  await initDb()
  if (typeof b.enabled === 'boolean' && Object.keys(b).length <= 2) {
    await setPixelEnabled(b.id, b.enabled)
    return NextResponse.json({ ok: true })
  }

  await updatePixel(b.id, b)
  const targets: any[] = Array.isArray(b.targets) ? b.targets : []
  if (targets.some((t) => !validPixelId(t?.platformPixelId))) {
    return NextResponse.json({ error: 'O ID do pixel tem só números (10 a 20 dígitos).' }, { status: 400 })
  }
  for (const target of targets) {
    const hasToken = typeof target.capiToken === 'string' && target.capiToken.trim() !== ''
    const name = target.name ?? null, testCode = target.testCode ?? null
    const platformPixelId = String(target.platformPixelId).trim()
    const sealed = hasToken ? seal(target.capiToken.trim()) : null
    if (target.id) await updateOwnedPixelTarget(b.id, target.id, platformPixelId, name, testCode, sealed)
    else await insertPixelTarget(newId(), b.id, platformPixelId, name, sealed, testCode)
  }
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const id = req.nextUrl.searchParams.get('id') || ''
  await initDb()
  await deletePixel(id)
  return NextResponse.json({ ok: true })
})
