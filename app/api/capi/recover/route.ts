import { NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { recoverManualCapi, recoverOrderCapi } from '@/lib/meta/capi-recover'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const POST = route({ auth: 'panel', body: z.looseObject({ city: z.any().optional(), country: z.any().optional(), currency: z.any().optional(), dashboardId: z.any().optional(), email: z.any().optional(), eventName: z.any().optional(), eventTimeIso: z.any().optional(), events: z.any().optional(), manual: z.any().optional(), name: z.any().optional(), orderId: z.any().optional(), phone: z.any().optional(), pixelId: z.any().optional(), productName: z.any().optional(), sourceUrl: z.any().optional(), state: z.any().optional(), value: z.any().optional(), valueCents: z.any().optional(), zip: z.any().optional() }) }, async ({ body }) => {
  const dashboardId = String(body?.dashboardId || '').trim()
  if (!dashboardId || !(await dashboardExists(dashboardId))) {
    return NextResponse.json({ ok: false, error: 'Operação não encontrada.' }, { status: 404 })
  }

  if (body?.manual === true) {
    const valueRaw = body.valueCents != null
      ? Number(body.valueCents)
      : body.value != null && body.value !== ''
        ? Math.round(Number(String(body.value).replace(',', '.')) * 100)
        : undefined
    const result = await recoverManualCapi(dashboardId, {
      eventName: String(body.eventName || ''),
      pixelId: body.pixelId ? String(body.pixelId) : null,
      eventTimeIso: body.eventTimeIso ? String(body.eventTimeIso) : null,
      email: body.email ? String(body.email) : null,
      phone: body.phone ? String(body.phone) : null,
      name: body.name ? String(body.name) : null,
      valueCents: Number.isFinite(valueRaw) ? valueRaw : undefined,
      currency: body.currency ? String(body.currency) : 'BRL',
      productName: body.productName ? String(body.productName) : null,
      sourceUrl: body.sourceUrl ? String(body.sourceUrl) : null,
      city: body.city ? String(body.city) : null,
      state: body.state ? String(body.state) : null,
      zip: body.zip ? String(body.zip) : null,
      country: body.country ? String(body.country) : null,
    })
    return NextResponse.json(result, { status: result.error ? 400 : 200 })
  }

  const orderId = String(body?.orderId || '').trim()
  if (!orderId) return NextResponse.json({ ok: false, error: 'Pedido ausente.' }, { status: 400 })
  const rawEvents: unknown[] = Array.isArray(body?.events) ? body.events : ['InitiateCheckout']
  const events = rawEvents.filter((e): e is 'InitiateCheckout' | 'Purchase' => e === 'InitiateCheckout' || e === 'Purchase')
  const result = await recoverOrderCapi(dashboardId, orderId, events.length ? events : ['InitiateCheckout'])
  return NextResponse.json(result, { status: result.error ? 400 : 200 })
})
