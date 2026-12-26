import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { dashboardExists } from '@/lib/db'
import { recoverManualCapi, recoverOrderCapi } from '@/lib/meta/capi-recover'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => null)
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
  } catch (e) {
    return errorResponse(e)
  }
}
