import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { reprocessOrder } from '@/lib/orders/order-reprocess'
import { errorResponse } from '@/lib/request'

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

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    await initDb()
    const q = req.nextUrl.searchParams
    const r: any = (await db.execute({ sql: `SELECT raw FROM orders WHERE id = ? AND dashboard_id = ?`, args: [q.get('id') || '', q.get('dashboardId') || ''] })).rows[0]
    if (!r) return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 })
    let raw = String(r.raw ?? '')
    try { raw = JSON.stringify(redact(JSON.parse(raw)), null, 2) } catch {}
    return NextResponse.json({ raw })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id } = await req.json()
    const r = await reprocessOrder(String(dashboardId || ''), String(id || ''))
    return NextResponse.json(r, { status: 'error' in r ? 400 : 200 })
  } catch (e) {
    return errorResponse(e)
  }
}
