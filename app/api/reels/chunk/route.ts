import { NextResponse } from 'next/server'
import { route } from '@/lib/http/route'
import { addChunk } from '@/lib/reels/reels'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Um pedaco do video, em bytes crus. */
export const PUT = route({ auth: 'panel' }, async ({ req }) => {
  const q = req.nextUrl.searchParams
  try {
    await addChunk(q.get('dashboardId') || '', q.get('id') || '', Number(q.get('idx')), new Uint8Array(await req.arrayBuffer()))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
  return { ok: true }
})
