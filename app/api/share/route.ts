import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { createShare, listShares, revokeShare } from '@/lib/auth/share-links'
import { parseBase } from '@/lib/orders/integration-url'
import { errorResponse, readContext } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    return NextResponse.json({ links: await listShares(dashboardId) })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    const made = await createShare(dashboardId, await req.json().catch(() => null))
    if (typeof made === 'string') return NextResponse.json({ error: made }, { status: 400 })
    return NextResponse.json({ ...made, url: `${parseBase(process.env.APP_URL)?.origin || req.nextUrl.origin}/compartilhado/${made.token}` })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId } = await readContext(req)
    const body = await req.json().catch(() => null)
    return (await revokeShare(dashboardId, String(body?.id ?? ''))) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Link não encontrado.' }, { status: 404 })
  } catch (e) {
    return errorResponse(e)
  }
}
