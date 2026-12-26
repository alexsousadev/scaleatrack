import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { getSettings, pushPublicKey, saveSettings } from '@/lib/notifications/notifications'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    return NextResponse.json({ settings: await getSettings(), publicKey: await pushPublicKey() })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    return NextResponse.json({ settings: await saveSettings(await req.json()) })
  } catch (e) {
    return errorResponse(e)
  }
}
