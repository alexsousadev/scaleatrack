import { NextResponse } from 'next/server'
import { initDb, newId } from '@/lib/db'
import { profileById, deletePost, insertPost, updatePost, type PostInput } from '@/lib/repo/organic-profiles'
import { day, int, isPostStatus } from '@/lib/organic/profiles'
import { route, z } from '@/lib/http/route'
import { bad } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

async function clean(dashboardId: string, b: any): Promise<PostInput | Response> {
  const title = str(b?.title, 200)
  if (!title) return bad('Informe o tema ou gancho do reel.')
  const status = String(b?.status || 'ideia')
  if (!isPostStatus(status)) return bad('Status inválido.')
  const profileId = str(b?.profileId, 40)
  if (!(await profileById(dashboardId, profileId))) return bad('Escolha o perfil do reel.', 404)
  const postUrl = str(b?.postUrl, 500)
  if (postUrl && !/^https?:\/\//i.test(postUrl)) return bad('O link do reel precisa começar com http:// ou https://')
  const plannedDate = b?.plannedDate ? day(b.plannedDate) : null
  const postedAt = b?.postedAt ? day(b.postedAt) : null
  if ((b?.plannedDate && !plannedDate) || (b?.postedAt && !postedAt)) return bad('Data inválida.')
  return {
    profile_id: profileId, code: str(b?.code, 20), title, cta_word: str(b?.ctaWord, 40), status, script_path: str(b?.scriptPath, 300), video_path: str(b?.videoPath, 300),
    post_url: postUrl, planned_date: plannedDate, posted_at: postedAt ?? (status === 'postado' ? new Date().toISOString().slice(0, 10) : null),
    views: int(b?.views), comments: int(b?.comments), saves: int(b?.saves), notes: str(b?.notes, 2000),
  }
}

const Body = z.looseObject({ dashboardId: z.any().optional(), id: z.any().optional() })

export const POST = route({ auth: 'panel', body: Body }, async ({ body }) => {
  const dashboardId = String(body.dashboardId ?? '')
  await initDb()
  const c = await clean(dashboardId, body)
  if (c instanceof Response) return c
  const id = newId()
  await insertPost(id, dashboardId, c)
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: Body }, async ({ body }) => {
  const dashboardId = String(body.dashboardId ?? ''), id = String(body.id ?? '')
  await initDb()
  const c = await clean(dashboardId, body)
  if (c instanceof Response) return c
  if (!(await updatePost(id, dashboardId, c))) return bad('Reel não encontrado.', 404)
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel', body: Body }, async ({ body }) => {
  await initDb()
  if (!(await deletePost(String(body.dashboardId ?? ''), String(body.id ?? '')))) return bad('Reel não encontrado.', 404)
  return NextResponse.json({ ok: true })
})
