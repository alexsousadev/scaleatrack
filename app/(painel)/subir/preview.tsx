'use client'

import { useState } from 'react'
import { CTAS, adHeadline, adMessage, type LaunchAd, type LaunchConfig } from '@/lib/launch/launch'
import Icon from '../../components/ui/icons'

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return 'seusite.com' } }

/** Previa aproximada, para conferir texto e corte enquanto preenche. */
export default function AdPreview({ c, pageName, selected, onSelect }: { c: LaunchConfig; pageName: string; selected: string; onSelect: (id: string) => void }) {
  const [mode, setMode] = useState<'feed' | 'story'>('feed')
  const [more, setMore] = useState(false)
  const index = Math.max(0, c.ads.findIndex((a) => a.id === selected))
  const ad: LaunchAd | undefined = c.ads[index]
  const message = adMessage(c, ad).trim()
  const headline = adHeadline(c, ad).trim()
  const cta = CTAS.find(([k]) => k === c.cta)?.[1] ?? 'Saiba mais'
  const site = c.displayLink.trim() || host(c.link)
  const name = pageName || 'Sua página'
  const step = (by: number) => onSelect(c.ads[(index + by + c.ads.length) % c.ads.length].id)

  const media = (className: string) => ad?.thumb
    ? <img src={ad.thumb} alt={`Criativo ${ad.name}`} className={`${className} object-cover`} />
    : <span className={`${className} grid place-items-center bg-[#e4e8ee] text-[#5b6678]`}><Icon name={ad?.kind === 'video' ? 'play' : 'creatives'} className="h-8 w-8" /></span>
  const avatar = <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-white">{name.charAt(0).toUpperCase()}</span>

  return (
    <section className="card overflow-hidden" aria-label="Prévia do anúncio">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 className="text-sm font-semibold">Prévia</h2>
        <div role="group" aria-label="Formato da prévia" className="flex gap-0.5">
          {([['feed', 'Feed'], ['story', 'Stories']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className="chip h-10 px-2.5 md:h-7">{label}</button>)}
        </div>
      </div>
      <div className="grid place-items-center bg-ink px-4 py-5">
        {mode === 'feed' ? (
          <div className="w-full max-w-[18rem] overflow-hidden rounded-lg bg-white text-[13px] leading-snug text-[#1c2433] shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
            <div className="flex items-center gap-2 p-3">{avatar}<span className="min-w-0"><span className="block truncate font-semibold">{name}</span><span className="block text-xs text-[#5b6678]">Patrocinado</span></span></div>
            <p className={`whitespace-pre-wrap break-words px-3 ${more ? 'max-h-56 overflow-y-auto' : 'line-clamp-3'} ${message ? '' : 'text-[#5b6678]'}`}>{message || 'O texto principal aparece aqui.'}</p>
            {message.length > 110 && <button type="button" onClick={() => setMore(!more)} className="px-3 text-[#5b6678] hover:underline">{more ? 'Ver menos' : 'Ver mais'}</button>}
            {media('mt-2.5 aspect-[4/5] w-full')}
            <div className="flex items-center gap-2 bg-[#f1f3f6] p-3">
              <span className="min-w-0 flex-1"><span className="block truncate text-xs text-[#5b6678]">{site}</span><span className="line-clamp-2 font-semibold">{headline || 'Título do anúncio'}</span></span>
              <span className="shrink-0 rounded-md bg-[#dfe3ea] px-2.5 py-1.5 text-xs font-semibold">{cta}</span>
            </div>
          </div>
        ) : (
          <div className="relative aspect-[9/16] w-full max-w-[13.5rem] overflow-hidden rounded-xl bg-black text-[13px] text-white shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
            {ad?.thumb ? <img src={ad.thumb} alt={`Criativo ${ad.name}`} className="h-full w-full object-contain" /> : media('h-full w-full')}
            <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-black/55 p-2.5">{avatar}<span className="min-w-0"><span className="block truncate font-semibold">{name}</span><span className="block text-xs text-white/80">Patrocinado</span></span></div>
            <div className="absolute inset-x-0 bottom-0 bg-black/60 p-3 text-center"><p className="line-clamp-2 text-left">{message}</p><span className="mt-2 inline-block rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#1c2433]">{cta}</span></div>
          </div>
        )}
      </div>
      {c.ads.length > 1 && (
        <div className="flex items-center justify-between border-t border-line px-3 py-2 text-sm">
          <button type="button" onClick={() => step(-1)} aria-label="Anúncio anterior" className="btn px-2"><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
          <span className="truncate px-2 text-muted">{ad?.name}, {index + 1} de {c.ads.length}</span>
          <button type="button" onClick={() => step(1)} aria-label="Próximo anúncio" className="btn px-2"><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
        </div>
      )}
    </section>
  )
}
