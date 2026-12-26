import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getCommentSettings, getCommentStatus, listComments, runCommentsFor, saveCommentSettings } from '@/lib/comments/comments'
import { DEFAULT_QUESTIONS, DEFAULT_WORDS } from '@/lib/comments/comments-config'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    if (!dashboardId) return NextResponse.json({ error: 'dashboardId ausente' }, { status: 400 })
    const [settings, status, comments] = await Promise.all([getCommentSettings(dashboardId), getCommentStatus(dashboardId), listComments(dashboardId)])
    return NextResponse.json({ settings, status, comments, defaults: { words: DEFAULT_WORDS, questions: DEFAULT_QUESTIONS } })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Salva as configuracoes ou, com `run`, confere os comentarios agora. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    const dashboardId = String(b?.dashboardId || '')
    if (!dashboardId) return NextResponse.json({ error: 'dashboardId ausente' }, { status: 400 })
    if (b.run) return NextResponse.json({ status: await runCommentsFor(dashboardId, true) })
    return NextResponse.json({ settings: await saveCommentSettings(dashboardId, b.settings) })
  } catch (e) {
    return errorResponse(e)
  }
}
