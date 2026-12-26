import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { normalizeLaunch } from '@/lib/launch/launch'
import { listOffers } from '@/lib/offers/offer-config'
import { errorResponse } from '@/lib/request'
import { urlParamsTemplate } from '@/lib/tracking/utm'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

/** Contas, ofertas, rascunhos e modelos. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const one = req.nextUrl.searchParams.get('id')
    const shape = (r: any, full: boolean) => {
      const config = normalizeLaunch(JSON.parse(String(r.config)))
      if (!full) config.ads = config.ads.map((a, i) => (i < 3 ? a : { ...a, thumb: undefined }))
      return { id: String(r.id), name: String(r.name), status: String(r.status), config, result: JSON.parse(String(r.result)), updatedAt: String(r.updated_at) }
    }
    if (one) {
      const r = await db.execute({ sql: `SELECT * FROM launches WHERE id = ? AND dashboard_id = ?`, args: [one, dashboardId] })
      return r.rows[0] ? NextResponse.json(shape(r.rows[0], true)) : bad('Rascunho não encontrado.', 404)
    }
    const [accounts, offers, pixels, rows] = await Promise.all([
      db.execute({ sql: `SELECT account_id AS id, name, currency, account_status AS status, enabled FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND access_token <> ''
            ORDER BY enabled DESC, (SELECT COUNT(*) FROM ad_objects o WHERE o.dashboard_id = ad_accounts.dashboard_id AND o.account_id = ad_accounts.account_id AND o.level = 'campaign' AND o.effective_status = 'ACTIVE') DESC, name`, args: [dashboardId] }),
      listOffers(dashboardId),
      db.execute({ sql: `SELECT p.offer_id, t.platform_pixel_id FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.dashboard_id = ? AND p.offer_id IS NOT NULL`, args: [dashboardId] }),
      db.execute({ sql: `SELECT * FROM launches WHERE dashboard_id = ? ORDER BY updated_at DESC LIMIT 60`, args: [dashboardId] }),
    ])
    // Orcamento diario do que ja esta rodando (CBO na campanha, ABO no conjunto), para prever o gasto do dia.
    const [active, dash] = await Promise.all([
      db.execute({
        sql: `SELECT COALESCE(o.campaign_id, o.object_id) AS campaign_id, o.account_id, SUM(o.daily_budget_cents) AS cents FROM ad_objects o
              WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level IN ('campaign', 'adset')
                AND o.effective_status = 'ACTIVE' AND o.daily_budget_cents > 0
                AND NOT EXISTS (SELECT 1 FROM ad_accounts a WHERE a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id
                                 AND (a.enabled = 0 OR (a.account_status IS NOT NULL AND a.account_status <> 1)))
                GROUP BY COALESCE(o.campaign_id, o.object_id), o.account_id`,
        args: [dashboardId],
      }),
      db.execute({ sql: `SELECT tz_offset FROM dashboards WHERE id = ?`, args: [dashboardId] }),
    ])
    return NextResponse.json({
      accounts: (accounts.rows as any[]).map((a) => ({ id: String(a.id), name: String(a.name), currency: String(a.currency), usable: a.status == null || Number(a.status) === 1, enabled: !!Number(a.enabled) })),
      offers: offers.map((o) => ({ id: o.id, name: o.name, pageUrl: o.pageUrl, pixelId: String((pixels.rows as any[]).find((p) => p.offer_id === o.id)?.platform_pixel_id ?? '') })),
      urlTags: urlParamsTemplate('meta'),
      launches: (rows.rows as any[]).map((r) => shape(r, false)),
      tzOffset: Number((dash.rows[0] as any)?.tz_offset ?? -3),
      activeBudgets: (active.rows as any[]).map((a) => ({ campaignId: String(a.campaign_id ?? ''), accountId: String(a.account_id), cents: Number(a.cents) || 0 })),
    })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Cria ou atualiza rascunho/modelo. O que ja comecou a ser enviado nao muda mais. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, template, name, config } = await req.json()
    await initDb()
    const exists = await db.execute({ sql: `SELECT 1 FROM dashboards WHERE id = ?`, args: [String(dashboardId || '')] })
    if (!exists.rows.length) return bad('Operação não encontrada.', 404)
    const c = normalizeLaunch(config)
    // Modelo guarda a estrutura; arquivos e nome sao de cada campanha.
    const fallbackMessage = c.message.trim() ? c.message : (c.ads.find((a) => a.message?.trim())?.message ?? '')
    const fallbackHeadline = c.headline.trim() ? c.headline : (c.ads.find((a) => a.headline?.trim())?.headline ?? '')
    const data = JSON.stringify(template ? { ...c, name: '', startAt: '', ads: [], message: fallbackMessage, headline: fallbackHeadline } : c)
    const label = String((template ? name : c.name) || '').trim().slice(0, 120) || (template ? '' : 'Sem nome')
    if (!label) return bad('Dê um nome para o modelo.')
    if (id) {
      const r = await db.execute({ sql: `UPDATE launches SET name = ?, config = ?, updated_at = datetime('now') WHERE id = ? AND dashboard_id = ? AND status = ?`, args: [label, data, id, dashboardId, template ? 'template' : 'draft'] })
      if (!r.rowsAffected) return bad('Esta campanha já começou a ser enviada e não pode mais ser editada. Duplique para mudar.', 409)
      return NextResponse.json({ id })
    }
    const created = newId()
    await db.execute({ sql: `INSERT INTO launches (id, dashboard_id, name, status, config) VALUES (?,?,?,?,?)`, args: [created, dashboardId, label, template ? 'template' : 'draft', data] })
    return NextResponse.json({ id: created })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Tira da lista do painel. Nao apaga nada na Meta. */
export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    await initDb()
    const r = await db.execute({ sql: `DELETE FROM launches WHERE id = ? AND dashboard_id = ? AND (status != 'publishing' OR updated_at < datetime('now', '-3 minutes'))`, args: [q.get('id') || '', q.get('dashboardId') || ''] })
    return r.rowsAffected ? NextResponse.json({ ok: true }) : bad('Não encontrado, ou ainda está sendo enviado.', 409)
  } catch (e) {
    return errorResponse(e)
  }
}
