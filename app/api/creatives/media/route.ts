import { unseal } from '@/lib/auth/secret-box'
import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { fetchAdMedia } from '@/lib/meta/meta'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Renova na Meta, se venceu ou o criativo mudou, a imagem e o texto de ate 50 anuncios da operacao.
 * Com `level` campaign ou adset, `ads` traz esses ids e cada um responde pelo primeiro anuncio dele, o mesmo que a previa abre.
 */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, ads, level } = await req.json()
    const asked = Array.isArray(ads) ? ads.map(String).slice(0, 50) : []
    await initDb()
    const column = level === 'campaign' ? 'campaign_id' : level === 'adset' ? 'adset_id' : null
    const first = new Map<string, { ad: string; total: number }>()
    if (column) {
      const found = (await db.execute({
        sql: `SELECT parent, object_id, total FROM (
                SELECT ${column} AS parent, object_id, COUNT(*) OVER (PARTITION BY ${column}) AS total,
                       ROW_NUMBER() OVER (PARTITION BY ${column} ORDER BY effective_status = 'ACTIVE' DESC, name) AS position
                FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level = 'ad' AND ${column} IN (SELECT value FROM json_each(?))
              ) WHERE position = 1`,
        args: [String(dashboardId || ''), JSON.stringify(asked)],
      })).rows as any[]
      for (const r of found) first.set(String(r.parent), { ad: String(r.object_id), total: Number(r.total) })
    }
    const ids = column ? [...first.values()].map((f) => f.ad) : asked
    const rows = (await db.execute({
      sql: `SELECT o.object_id, o.account_id, a.access_token FROM ad_objects o
            JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.platform = o.platform AND a.account_id = o.account_id
            WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'ad' AND o.object_id IN (SELECT value FROM json_each(?))
              AND NOT EXISTS (SELECT 1 FROM ad_media m WHERE m.dashboard_id = o.dashboard_id AND m.ad_id = o.object_id
                AND m.expires_at > unixepoch() + 3600 AND (o.creative_id IS NULL OR m.creative_id IS NULL OR m.creative_id = o.creative_id))`,
      args: [String(dashboardId || ''), JSON.stringify(ids)],
    })).rows as any[]
    const accounts = new Map<string, { token: string; ids: string[] }>()
    for (const r of rows) {
      const entry = accounts.get(String(r.account_id)) ?? { token: unseal(r.access_token) || process.env.META_ACCESS_TOKEN || '', ids: [] as string[] }
      entry.ids.push(String(r.object_id))
      accounts.set(String(r.account_id), entry)
    }
    // Conta no limite da Meta nao impede as outras de carregar.
    const results = await Promise.allSettled([...accounts].map(([id, a]) => fetchAdMedia(dashboardId, id, a.token, a.ids)))
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    for (const f of failed) console.warn('Imagens da Meta:', f.reason?.message)
    const media = (await db.execute({
      sql: `SELECT ad_id, kind, media_key, image, title, body FROM ad_media WHERE dashboard_id = ? AND ad_id IN (SELECT value FROM json_each(?))`,
      args: [String(dashboardId || ''), JSON.stringify(ids)],
    })).rows as any[]
    const byAd = Object.fromEntries(media.map((m) => [m.ad_id, { kind: m.kind, key: m.media_key, image: m.image, title: m.title, body: m.body }]))
    return NextResponse.json({
      media: column ? Object.fromEntries([...first].filter(([, f]) => byAd[f.ad]).map(([id, f]) => [id, { ...byAd[f.ad], total: f.total }])) : byAd,
      failed: failed.length,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
