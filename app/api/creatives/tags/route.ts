import { NextRequest, NextResponse } from 'next/server'
import { panelGuard } from '@/lib/auth/panel-auth'
import { cleanTag, listTags, MAX_TAGS, setTag } from '@/lib/creatives/creative-tags'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  return NextResponse.json({ tags: await listTags(dashboardId) })
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  const b = await req.json().catch(() => null)
  const key = String(b?.key || '').slice(0, 200)
  const tag = cleanTag(b?.tag)
  if (!b?.dashboardId || !key || !tag || typeof b.on !== 'boolean') return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 })
  const ok = await setTag(String(b.dashboardId), key, tag, b.on)
  if (!ok) return NextResponse.json({ error: `Use no máximo ${MAX_TAGS} tags por criativo.` }, { status: 422 })
  return NextResponse.json({ tags: (await listTags(String(b.dashboardId)))[key] ?? [] })
}
