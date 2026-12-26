import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { orderRaw } from '@/lib/repo/orders'
import { reprocessOrder } from '@/lib/orders/order-reprocess'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SENSITIVE_KEY = /secret|token|hottok|password|authorization|api_?key/i

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v)
    }
    return out
  }
  return value
}

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  await initDb()
  const q = req.nextUrl.searchParams
  let raw = await orderRaw(q.get('id') || '', q.get('dashboardId') || '')
  if (raw === undefined) return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 })
  try { raw = JSON.stringify(redact(JSON.parse(raw)), null, 2) } catch {}
  return NextResponse.json({ raw })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, id } = body
  const r = await reprocessOrder(String(dashboardId || ''), String(id || ''))
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
})
