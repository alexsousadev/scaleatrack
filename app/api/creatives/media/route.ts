import { unseal } from '@/lib/auth/secret-box'
import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { adMediaFor, adsMissingMedia, firstAdPerParent } from '@/lib/repo/creatives'
import { fetchAdMedia } from '@/lib/meta/meta'
import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Renova na Meta, se venceu ou o criativo mudou, a imagem e o texto de ate 50 anuncios da operacao.
 * Com `level` campaign ou adset, `ads` traz esses ids e cada um responde pelo primeiro anuncio dele, o mesmo que a previa abre.
 */
export const POST = route({ auth: 'panel', body: z.looseObject({ dashboardId: z.any().optional(), ads: z.any().optional(), level: z.any().optional() }) }, async ({ body }) => {
  const { dashboardId, ads, level } = body
  const asked = Array.isArray(ads) ? ads.map(String).slice(0, 50) : []
  await initDb()
  const column = level === 'campaign' ? 'campaign_id' : level === 'adset' ? 'adset_id' : null
  const first = new Map<string, { ad: string; total: number }>()
  if (column) {
    const found = await firstAdPerParent(String(dashboardId || ''), column, asked)
    for (const r of found) first.set(String(r.parent), { ad: String(r.object_id), total: Number(r.total) })
  }
  const ids = column ? [...first.values()].map((f) => f.ad) : asked
  const rows = await adsMissingMedia(String(dashboardId || ''), ids)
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
  const media = await adMediaFor(String(dashboardId || ''), ids)
  const byAd = Object.fromEntries(media.map((m) => [m.ad_id, { kind: m.kind, key: m.media_key, image: m.image, title: m.title, body: m.body }]))
  return NextResponse.json({
    media: column ? Object.fromEntries([...first].filter(([, f]) => byAd[f.ad]).map(([id, f]) => [id, { ...byAd[f.ad], total: f.total }])) : byAd,
    failed: failed.length,
  })
})
