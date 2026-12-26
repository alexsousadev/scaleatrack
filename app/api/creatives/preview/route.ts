import { unseal } from '@/lib/auth/secret-box'
import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { previewAds } from '@/lib/repo/creatives'
import { GRAPH, graph } from '@/lib/meta/meta'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const FORMATS = ['MOBILE_FEED_STANDARD', 'DESKTOP_FEED_STANDARD', 'INSTAGRAM_STANDARD', 'INSTAGRAM_STORY', 'INSTAGRAM_REELS']
const PARENT: Record<string, string> = { ad: 'object_id', adset: 'adset_id', campaign: 'campaign_id' }

/** Sem `format`: lista os anuncios da campanha, do conjunto ou o proprio. Com `format`: endereco da previa da Meta. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  const id = q.get('id') || '', format = q.get('format')
  const column = Object.hasOwn(PARENT, q.get('level') || 'ad') ? PARENT[q.get('level') || 'ad'] : null
  if (!column || (format && !FORMATS.includes(format))) return NextResponse.json({ error: 'Prévia inválida.' }, { status: 400 })
  await initDb()
  const ads = await previewAds(q.get('dashboardId') || '', column as 'object_id' | 'adset_id' | 'campaign_id', id)
  if (!ads.length) return NextResponse.json({ error: 'Nenhum anúncio encontrado aqui. Clique em Atualizar e tente de novo.' }, { status: 404 })
  if (!format) return NextResponse.json({ ads: ads.map((a) => ({ id: String(a.object_id), name: a.name, accountId: String(a.account_id) })) })

  const token = unseal(ads[0].access_token) || process.env.META_ACCESS_TOKEN || ''
  const res = await graph<{ data?: { body?: string }[] }>(`${GRAPH}/${ads[0].object_id}/previews?ad_format=${format}&access_token=${encodeURIComponent(token)}`)
    .catch((e: any) => { console.warn('Previa da Meta:', e?.message); return null })
  // So o endereco sai daqui, nunca o HTML; e so se for da propria Meta.
  const src = res?.data?.[0]?.body?.match(/src="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&')
  if (!src || !/^https:\/\/([a-z0-9-]+\.)*facebook\.com\//.test(src)) {
    return NextResponse.json({ error: 'A Meta não gerou a prévia neste formato. Tente outro formato ou abra no gerenciador.' }, { status: 502 })
  }
  return NextResponse.json({ src })
})
