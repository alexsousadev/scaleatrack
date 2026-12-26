import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { exportPack, importPack } from '@/lib/config-pack'
import { MAX_PACK_CHARS, SECTIONS, validatePack, type Section } from '@/lib/config-pack-schema'
import { db, initDb } from '@/lib/db'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    return new Response(JSON.stringify(await exportPack(dashboardId), null, 2), {
      headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="scaletrack-config.json"', 'Cache-Control': 'no-store' },
    })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Corpo: { dashboardId, pack, sections, apply }. Sem apply, so devolve a previa. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const text = await req.text()
    if (text.length > MAX_PACK_CHARS) return bad('Arquivo grande demais.', 413)
    let body: any
    try { body = JSON.parse(text) } catch { return bad('JSON inválido.') }
    await initDb()
    const dashboardId = String(body?.dashboardId ?? '')
    if (!(await db.execute({ sql: `SELECT 1 FROM dashboards WHERE id = ?`, args: [dashboardId] })).rows.length) return bad('Operação não encontrada.', 404)
    const checked = validatePack(body?.pack)
    if ('error' in checked) return bad(`Pacote inválido. ${checked.error}`)
    const sections = Array.isArray(body?.sections) ? body.sections : null
    if (!sections || !sections.every((s: unknown) => (SECTIONS as readonly string[]).includes(String(s)))) return bad('Escolha o que importar.')
    const plan = await importPack(dashboardId, checked.pack, sections as Section[], body?.apply === true)
    return NextResponse.json({ applied: body?.apply === true, available: SECTIONS.filter((s) => checked.pack[s] !== undefined), plan })
  } catch (e) {
    return errorResponse(e)
  }
}
