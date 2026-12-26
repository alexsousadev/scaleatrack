import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { integrationPlatform } from '@/lib/orders/integration-platform'
import { integrationUrl } from '@/lib/orders/integration-url'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function maskToken(token: string) {
  if (!token) return ''
  return `${token.slice(0, 3)}****${token.slice(-6)}`
}

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const r = await db.execute({
      sql: `SELECT id, name, platform, currency, token, enabled, last_used_at, created_at
            FROM api_tokens WHERE dashboard_id = ? ORDER BY created_at DESC`,
      args: [dashboardId],
    })
    return NextResponse.json({
      tokens: (r.rows as any[]).map((t) => ({ ...t, platform: integrationPlatform(t.platform, t.name), token: maskToken(String(t.token || '')), url: integrationUrl(req, integrationPlatform(t.platform, t.name), String(t.token)) })),
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, name, platform } = await req.json()
    await initDb()
    const count = await db.execute({ sql: `SELECT COUNT(*) AS total FROM api_tokens WHERE dashboard_id = ?`, args: [dashboardId] })
    if (Number((count.rows[0] as any)?.total || 0) >= 20) {
      return NextResponse.json({ error: 'Limite de 20 URLs atingido. Exclua uma que não usa mais.' }, { status: 400 })
    }
    const token = `lt_${newId()}${newId()}`
    const id = newId()
    await db.execute({
      sql: `INSERT INTO api_tokens (id, dashboard_id, name, platform, token) VALUES (?,?,?,?,?)`,
      args: [id, dashboardId, name || 'Token API', integrationPlatform(platform), token],
    })
    return NextResponse.json({ id, token, url: integrationUrl(req, integrationPlatform(platform), token) })
  } catch (e) {
    return errorResponse(e)
  }
}

const CURRENCIES = ['BRL', 'USD', 'EUR']

/** Moeda da conexao, para plataformas que nao informam no webhook. Vale para as proximas vendas. */
export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { id, currency } = await req.json()
    if (!CURRENCIES.includes(currency)) return NextResponse.json({ error: 'Moeda inválida.' }, { status: 400 })
    await initDb()
    await db.execute({ sql: `UPDATE api_tokens SET currency = ? WHERE id = ?`, args: [currency, String(id || '')] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const id = req.nextUrl.searchParams.get('id') || ''
    await initDb()
    await db.execute({ sql: `DELETE FROM api_tokens WHERE id = ?`, args: [id] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
