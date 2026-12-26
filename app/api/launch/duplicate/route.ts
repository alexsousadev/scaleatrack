import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { duplicateLaunchDrafts } from '@/lib/launch/launch-drafts'
import { launchErrorResponse } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, id, count, nameBase, keepStartAt } = await req.json()
    const { created } = await duplicateLaunchDrafts(String(dashboardId || ''), String(id || ''), {
      count: count !== undefined ? Number(count) : undefined,
      nameBase: typeof nameBase === 'string' ? nameBase : undefined,
      keepStartAt: keepStartAt === true,
    })
    return NextResponse.json({ created: created.map(({ id: itemId, name }) => ({ id: itemId, name })) })
  } catch (e) {
    return launchErrorResponse(e)
  }
}
