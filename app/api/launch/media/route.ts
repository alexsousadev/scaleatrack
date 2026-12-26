import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { LaunchError, launchAccount, launchErrorResponse, uploadImage, videoChunk, videoFinish, videoStart } from '@/lib/launch/launch-meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/* A Vercel recusa corpo acima de 4,5 MB: o video chega em pedacos e cada um segue direto para a Meta. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    const { id, token } = await launchAccount(q.get('dashboardId') || '', q.get('accountId') || '')
    const session = q.get('session') || ''
    switch (q.get('step')) {
      case 'image': return NextResponse.json(await uploadImage(id, token, Buffer.from(await req.arrayBuffer())))
      case 'start': return NextResponse.json(await videoStart(id, token, Number(q.get('size'))))
      case 'chunk': return NextResponse.json(await videoChunk(id, token, session, q.get('offset') || '0', Buffer.from(await req.arrayBuffer())))
      case 'finish': return NextResponse.json(await videoFinish(id, token, session, (q.get('title') || 'Vídeo').slice(0, 100)))
      default: throw new LaunchError('Envio inválido.')
    }
  } catch (e) {
    return launchErrorResponse(e)
  }
}
