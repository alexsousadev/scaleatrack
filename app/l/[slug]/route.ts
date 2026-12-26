import { NextResponse } from 'next/server'
import { initDb } from '@/lib/db'
import { httpUrl, validSlug } from '@/lib/organic/organic-links'
import { countOrganicClick, organicLinkBySlug } from '@/lib/repo/organic'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const notFound = () => new NextResponse('Link não encontrado.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
const redirect = (url: string) => NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'no-store' } })

/** Link curto: conta o clique e manda para o destino salvo (nunca para um endereco vindo da requisicao). */
export const GET = route<undefined, undefined, { slug: string }>({ auth: 'none', onError: notFound }, async ({ params }) => {
  const slug = String(params.slug || '').toLowerCase()
  if (!validSlug(slug)) return notFound()
  await initDb()
  const hit = await countOrganicClick(slug)
  const target = httpUrl(hit?.target_url)
  return target ? redirect(target.toString()) : notFound()
})

export const HEAD = route<undefined, undefined, { slug: string }>({ auth: 'none', onError: notFound }, async ({ params }) => {
  const slug = String(params.slug || '').toLowerCase()
  if (!validSlug(slug)) return notFound()
  await initDb()
  const target = httpUrl((await organicLinkBySlug(slug))?.target_url)
  return target ? redirect(target.toString()) : notFound()
})
