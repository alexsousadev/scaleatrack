import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { launchErrorResponse, setAdStatus } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BATCH = 50

/** Liga ou desliga na Meta uma campanha, um conjunto ou um anuncio. Com `ids`, faz em lote e devolve o resultado de cada um. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, ids, on } = await req.json()
    if (typeof on !== 'boolean') return NextResponse.json({ error: 'Status inválido.' }, { status: 400 })
    // A pessoa decidiu na mao: nenhuma regra reativa este item pelo que pausou antes.
    const release = (item: string) => db.execute({ sql: `UPDATE rule_runs SET released = 1 WHERE dashboard_id = ? AND object_id = ?`, args: [String(dashboardId), item] })
    if (Array.isArray(ids)) {
      const list = [...new Set(ids.map(String).filter(Boolean))]
      if (!list.length || list.length > MAX_BATCH) return NextResponse.json({ error: `Escolha de 1 a ${MAX_BATCH} itens.` }, { status: 400 })
      const results: { id: string; ok: boolean; status?: string; effective?: string; error?: string }[] = []
      const deadline = Date.now() + 50000
      for (let i = 0; i < list.length; i += 5) {
        if (Date.now() > deadline) { results.push(...list.slice(i).map((x) => ({ id: x, ok: false, error: 'Tempo esgotado. Tente de novo.' }))); break }
        results.push(...await Promise.all(list.slice(i, i + 5).map(async (x) => {
          try {
            const done = await setAdStatus(String(dashboardId || ''), x, on)
            await release(x)
            return { id: x, ok: true, ...done }
          } catch (e: any) {
            return { id: x, ok: false, error: String(e?.message || 'A Meta não respondeu.') }
          }
        })))
      }
      return NextResponse.json({ results })
    }
    const done = await setAdStatus(String(dashboardId || ''), String(id || ''), on)
    await release(String(id))
    return NextResponse.json(done)
  } catch (e) {
    return launchErrorResponse(e)
  }
}
