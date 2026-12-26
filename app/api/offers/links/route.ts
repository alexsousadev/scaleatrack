import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { findOffer, listOffers, offerIds } from '@/lib/offers/offer-config'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Campanhas com a oferta de cada uma e de onde veio o vinculo. */
export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const campaignId = req.nextUrl.searchParams.get('campaignId')
    if (campaignId) {
      const rows = (await db.execute({
        sql: `SELECT object_id AS id, level, name, adset_id, effective_status AS status FROM ad_objects
              WHERE dashboard_id = ? AND campaign_id = ? AND level IN ('adset', 'ad') ORDER BY effective_status = 'ACTIVE' DESC, name`,
        args: [dashboardId, campaignId],
      })).rows as any[]
      const item = (r: any) => ({ id: String(r.id), name: r.name || String(r.id), status: r.status })
      return NextResponse.json({
        adsets: rows.filter((r) => r.level === 'adset').map((s) => ({ ...item(s), ads: rows.filter((a) => a.level === 'ad' && a.adset_id === s.id).map(item) })),
      })
    }
    const [resolver, accounts, campaigns, links, offers] = await Promise.all([
      offerResolver(dashboardId),
      db.execute({ sql: `SELECT account_id AS id, name, enabled FROM ad_accounts WHERE dashboard_id = ? ORDER BY enabled DESC, name`, args: [dashboardId] }),
      db.execute({ sql: `SELECT object_id AS id, name, account_id, effective_status AS status FROM ad_objects WHERE dashboard_id = ? AND level = 'campaign' ORDER BY effective_status = 'ACTIVE' DESC, object_id DESC`, args: [dashboardId] }),
      db.execute({ sql: `SELECT object_id, offer_id FROM offer_links WHERE dashboard_id = ?`, args: [dashboardId] }),
      listOffers(dashboardId),
    ])
    const mainOf = new Map(offers.flatMap((o) => offerIds(o).map((id) => [id, o.id] as const)))
    const manual = new Map((links.rows as any[]).map((l) => [String(l.object_id), mainOf.get(String(l.offer_id)) ?? null]))
    return NextResponse.json({
      accounts: (accounts.rows as any[]).map((a) => ({ ...a, linkedTo: manual.get(String(a.id)) ?? null })),
      campaigns: (campaigns.rows as any[]).map((c) => ({
        id: String(c.id), name: c.name, accountId: String(c.account_id), status: c.status,
        linkedTo: manual.get(String(c.id)) ?? null, offer: resolver.ofCampaign(String(c.id)) ?? null,
      })),
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, offerId, objectId, objectIds, level, on } = await req.json()
    const ids = [...new Set((Array.isArray(objectIds) ? objectIds : [objectId]).filter(Boolean).map(String))].slice(0, 500)
    await initDb()
    if (!ids.length || !['account', 'campaign'].includes(level)) return NextResponse.json({ error: 'Vínculo inválido.' }, { status: 400 })
    const offer = await findOffer(String(dashboardId || ''), String(offerId || ''))
    if (!offer) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 })
    await db.batch(ids.map((id) => on
      ? { sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) VALUES (?,?,?,?) ON CONFLICT (dashboard_id, object_id) DO UPDATE SET offer_id = excluded.offer_id, level = excluded.level`, args: [dashboardId, id, level, offer.id] }
      : { sql: `DELETE FROM offer_links WHERE dashboard_id = ? AND object_id = ? AND offer_id IN (SELECT value FROM json_each(?))`, args: [dashboardId, id, JSON.stringify(offerIds(offer))] }), 'write')
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
