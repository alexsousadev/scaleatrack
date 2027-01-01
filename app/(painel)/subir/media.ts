import type { LaunchAd } from '@/lib/launch/launch'

const CHUNK = 4 * 1024 * 1024 // a Vercel recusa corpo acima de 4,5 MB

async function send(query: Record<string, string>, body?: Blob) {
  const res = await fetch(`/api/launch/media?${new URLSearchParams(query)}`, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error([j?.error || 'O envio do arquivo falhou. Tente de novo.', j?.help].filter(Boolean).join(' '))
  return j
}

const draw = (source: CanvasImageSource, w: number, h: number, max: number, quality: number) => {
  const scale = Math.min(1, max / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return { canvas, url: canvas.toDataURL('image/jpeg', quality) }
}

async function videoThumb(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.src = url
    const wait = (event: string) => new Promise<void>((ok, fail) => { v.addEventListener(event, () => ok(), { once: true }); v.addEventListener('error', () => fail(), { once: true }); setTimeout(fail, 8000) })
    await wait('loadeddata')
    const seeked = wait('seeked')
    v.currentTime = Math.min(1, (v.duration || 2) / 2)
    await seeked
    return draw(v, v.videoWidth, v.videoHeight, 360, 0.65).url
  } catch {
    return undefined // sem miniatura o envio continua
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Sobe para a biblioteca de midia da conta. Nao cria anuncio. */
export async function uploadMedia(file: File, target: { dashboardId: string; accountId: string }, onProgress: (ratio: number) => void): Promise<Pick<LaunchAd, 'kind' | 'hash' | 'videoId' | 'thumb'>> {
  if (file.type.startsWith('image/')) {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Não deu para abrir esta imagem. Use JPG ou PNG.') })
    const thumb = draw(bitmap, bitmap.width, bitmap.height, 360, 0.65).url
    let body: Blob = file
    if (file.size > CHUNK || !/^image\/(jpeg|png)$/.test(file.type)) {
      const { canvas } = draw(bitmap, bitmap.width, bitmap.height, 2160, 0.7)
      body = (await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92))) ?? file
    }
    const { hash } = await send({ ...target, step: 'image' }, body)
    return { kind: 'image', hash, thumb }
  }
  if (!file.type.startsWith('video/')) throw new Error('Use imagem (JPG, PNG) ou vídeo (MP4, MOV).')
  const thumb = await videoThumb(file)
  const start = await send({ ...target, step: 'start', size: String(file.size) })
  const session = String(start.upload_session_id)
  let from = Number(start.start_offset)
  let to = Number(start.end_offset)
  while (from < to) {
    const next = await send({ ...target, step: 'chunk', session, offset: String(from) }, file.slice(from, Math.min(to, from + CHUNK)))
    if (Number(next.start_offset) <= from) throw new Error('A Meta parou de receber o vídeo. Tente de novo.')
    from = Number(next.start_offset)
    to = Number(next.end_offset)
    onProgress(Math.min(1, from / file.size))
  }
  await send({ ...target, step: 'finish', session, title: file.name })
  return { kind: 'video', videoId: String(start.video_id), thumb }
}
