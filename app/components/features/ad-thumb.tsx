'use client'

import { useState } from 'react'
import Icon from '../ui/icons'

export type Media = { total?: number; kind: 'video' | 'image' | null; key: string | null; image: string | null; title: string | null; body: string | null }

export default function Thumb({ media, className, small }: { media: Media | null; className: string; small?: boolean }) {
  const [broken, setBroken] = useState('')
  const src = media?.image && media.image !== broken ? media.image : null
  return (
    <span className={`relative grid place-items-center overflow-hidden bg-ink text-muted ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} className="absolute inset-0 h-full w-full object-cover" /> : <Icon name="creatives" className={small ? 'h-4 w-4' : 'h-8 w-8'} />}
      {media?.kind === 'video' && !small && <span className="absolute bottom-3 left-3 flex items-center gap-1 rounded-md bg-ink/80 px-2 py-1 text-xs text-fg"><Icon name="play" className="h-3 w-3" />Vídeo</span>}
    </span>
  )
}
