import { videoBytes, videoFor } from '@/lib/reels/reels'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Publico de proposito: a Meta baixa o reel daqui. A chave aleatoria do job autentica. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; secret: string }> }) {
  const { id, secret } = await params
  const video = await videoFor(id, secret)
  if (!video) return new Response('Não encontrado', { status: 404 })
  const size = Number(video.size)
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '')
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const parts = videoBytes(id, start, end)
  const body = new ReadableStream({
    async pull(controller) {
      const next = await parts.next()
      if (next.done) controller.close()
      else controller.enqueue(new Uint8Array(next.value))
    },
  })
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': video.mime, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}
