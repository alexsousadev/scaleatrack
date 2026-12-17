import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { fetchAdMedia } from '@/lib/meta'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Renova na Meta, se venceu ou o criativo mudou, a imagem e o texto de ate 50 anuncios da operacao. */
export async function POST(req: NextRequest) {
  try {
    const { dashboardId, ads } = await req.json()
    const ids = Array.isArray(ads) ? ads.map(String).slice(0, 50) : []
    await initDb()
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
      const entry = accounts.get(String(r.account_id)) ?? { token: r.access_token || process.env.META_ACCESS_TOKEN || '', ids: [] as string[] }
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
    return NextResponse.json({
      media: Object.fromEntries(media.map((m) => [m.ad_id, { kind: m.kind, key: m.media_key, image: m.image, title: m.title, body: m.body }])),
      failed: failed.length,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
