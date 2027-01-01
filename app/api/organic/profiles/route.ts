import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { dashboardRowExists } from '@/lib/repo/dashboards'
import { organicLinkById, organicLinkStats, organicLinksOf } from '@/lib/repo/organic'
import { deleteProfile, insertProfile, listPosts, listProfiles, profileById, updateProfile, type ProfileInput } from '@/lib/repo/organic-profiles'
import { cleanHandle, int, isPlatform, isProfileStatus } from '@/lib/organic/profiles'
import { accountsOf, removeProfileDirects } from '@/lib/directs/directs'
import { route, z } from '@/lib/http/route'
import { bad, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

/** Valida o corpo; devolve os campos prontos para gravar. */
async function clean(dashboardId: string, b: any): Promise<ProfileInput | Response> {
  const handle = cleanHandle(b?.handle)
  if (!handle) return bad('Informe o @ do perfil.')
  const status = String(b?.status || 'criando')
  if (!isProfileStatus(status)) return bad('Status inválido.')
  const platform = String(b?.platform || 'instagram')
  if (!isPlatform(platform)) return bad('Plataforma inválida.')
  const linkId = str(b?.organicLinkId, 40) || null
  if (linkId && !(await organicLinkById(dashboardId, linkId))) return bad('Link rastreado não encontrado.', 404)
  return {
    handle, name: str(b?.name, 120), niche: str(b?.niche, 120), platform, language: str(b?.language, 12) || 'pt-BR', status,
    product: str(b?.product, 160), price_cents: int(b?.priceCents, 1e9), bio_link: str(b?.bioLink, 500), organic_link_id: linkId,
    followers: int(b?.followers, 1e10), notes: str(b?.notes, 2000), folder: str(b?.folder, 300),
  }
}

/** Perfis, reels e links rastreados; vendas e receita de cada perfil vem do link da bio vinculado. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, currency } = await readContext(req)
  await initDb()
  const [profiles, posts, links, accounts] = await Promise.all([listProfiles(dashboardId), listPosts(dashboardId), organicLinksOf(dashboardId, true), accountsOf(dashboardId)])
  const stats = new Map<string, { clicks: number; visits: number; sales: number; revenue: number }>()
  for (const p of profiles) {
    const link = p.organic_link_id ? links.find((l) => l.id === p.organic_link_id) : null
    if (!link) continue
    const row = (await organicLinkStats(dashboardId, [link.offer_id], range.fromUtc, range.toUtc, true)).find((l) => l.id === link.id)
    if (row) stats.set(p.id, { clicks: Number(row.clicks), visits: Number(row.visits), sales: Number(row.sales), revenue: Number(row.revenue) })
  }
  return NextResponse.json({
    currency,
    profiles: profiles.map((p) => ({
      id: p.id, handle: p.handle, name: p.name, niche: p.niche, platform: p.platform, language: p.language, status: p.status, product: p.product,
      priceCents: Number(p.price_cents), bioLink: p.bio_link, organicLinkId: p.organic_link_id, followers: Number(p.followers), notes: p.notes, folder: p.folder,
      createdAt: p.created_at, stats: stats.get(p.id) ?? null, igUsername: accounts.find((a) => a.profile_id === p.id)?.username ?? null,
    })),
    posts: posts.map((r) => ({
      id: r.id, profileId: r.profile_id, code: r.code, title: r.title, ctaWord: r.cta_word, status: r.status, scriptPath: r.script_path, videoPath: r.video_path,
      postUrl: r.post_url, plannedDate: r.planned_date, postedAt: r.posted_at, views: Number(r.views), comments: Number(r.comments), saves: Number(r.saves), notes: r.notes,
    })),
    links: links.map((l) => ({ id: l.id, label: `${l.offer_name ?? 'Oferta'} · ${l.channel}/${l.placement} · ${l.campaign}${l.archived ? ' (arquivado)' : ''}` })),
  })
})

const Body = z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() })

export const POST = route({ auth: 'panel', body: Body }, async ({ body }) => {
  const dashboardId = String(body.dashboardId ?? '')
  await initDb()
  if (!(await dashboardRowExists(dashboardId))) return bad('Operação não encontrada.', 404)
  const c = await clean(dashboardId, body)
  if (c instanceof Response) return c
  const id = newId()
  await insertProfile(id, dashboardId, c)
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: Body }, async ({ body }) => {
  const dashboardId = String(body.dashboardId ?? ''), id = String(body.id ?? '')
  await initDb()
  if (!(await profileById(dashboardId, id))) return bad('Perfil não encontrado.', 404)
  const c = await clean(dashboardId, body)
  if (c instanceof Response) return c
  await updateProfile(id, dashboardId, c)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: Body }, async ({ body }) => {
  const dashboardId = String(body.dashboardId ?? ''), id = String(body.id ?? '')
  await initDb()
  if (!(await profileById(dashboardId, id))) return bad('Perfil não encontrado.', 404)
  await removeProfileDirects(dashboardId, id)
  await deleteProfile(dashboardId, id)
  return NextResponse.json({ ok: true })
})
