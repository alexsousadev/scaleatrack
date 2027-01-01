import { NextRequest } from 'next/server'
import { db, initDb } from './db'
import { buildRange, type Filters, type Range } from './metrics'

// Fuso e moeda nao mudam depois de criada a operacao.
const known = new Map<string, { row: { tz_offset?: unknown; currency?: unknown }; at: number }>()
export const forgetDashboardContext = (id: string) => known.delete(id)

/** Le dashboardId + periodo + filtros da querystring. */
export async function readContext(req: NextRequest): Promise<{ dashboardId: string; range: Range; filters: Filters; tzOffset: number; currency: string }> {
  const q = req.nextUrl.searchParams
  const dashboardId = q.get('dashboardId') || ''
  if (!dashboardId) throw new Response('dashboardId ausente', { status: 400 })

  await initDb()
  let hit = known.get(dashboardId)
  if (!hit || Date.now() - hit.at > 300000) {
    const d = await db.execute({ sql: `SELECT tz_offset, currency FROM dashboards WHERE id = ?`, args: [dashboardId] })
    if (!d.rows.length) throw new Response('dashboard nao encontrado', { status: 404 })
    known.set(dashboardId, (hit = { row: d.rows[0] as { tz_offset?: unknown; currency?: unknown }, at: Date.now() }))
  }
  const row = hit.row
  const tzOffset = Number(row?.tz_offset ?? -3)

  const today = new Date(Date.now() + tzOffset * 3600 * 1000).toISOString().slice(0, 10)
  const range = buildRange(q.get('from') || today, q.get('to') || today, tzOffset)

  const list = (k: string) => {
    const v = q.get(k)
    return v ? v.split(',').filter(Boolean) : null
  }

  return {
    dashboardId,
    range,
    tzOffset,
    currency: String(row?.currency ?? 'BRL'),
    filters: {
      productNames: list('products'),
      platforms: list('platforms'),
      adAccountIds: list('accounts'),
      trafficSource: q.get('trafficSource'),
    },
  }
}

/** Mensagem do proprio app (Error/LaunchError) vai para a tela; erro de banco ou de runtime fica so no log. */
export function errorResponse(e: unknown) {
  if (e instanceof Response) return e
  const err = e as Error & { code?: unknown }
  const internal = !err?.message || /libsql|sqlite/i.test(`${err.name} ${err.code ?? ''} ${err.message}`) ||
    e instanceof TypeError || e instanceof RangeError || e instanceof SyntaxError || e instanceof ReferenceError
  console.error('[api]', e)
  return new Response(JSON.stringify({ error: internal ? 'erro interno' : err.message }), {
    status: 500,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Resposta de erro simples `{ error }`, com a mensagem que vai para a tela. */
export const bad = (error: string, status = 400) => Response.json({ error }, { status })
