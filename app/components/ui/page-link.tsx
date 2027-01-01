'use client'

import { useState } from 'react'
import Icon from './icons'

/** Link da pagina de vendas: abre numa aba nova e copia com um clique. */
/** fallback: destino dos anuncios, quando a oferta nao tem pagina cadastrada. */
export default function PageLink({ url, fallback = '', className = '' }: { url: string; fallback?: string; className?: string }) {
  const fromAd = !url && !!fallback
  url = url || fallback
  const [copied, setCopied] = useState(false)
  if (!url) return <span className={`text-xs text-muted ${className}`}>Sem página cadastrada</span>
  const href = /^https?:\/\//i.test(url) ? url : `https://${url}`
  return (
    <span className={`flex min-w-0 items-center gap-1 ${className}`}>
      <a href={href} target="_blank" rel="noopener noreferrer" title={fromAd ? `${href}\nPega do destino dos anúncios. Cadastre a página na oferta para fixar.` : href} className="flex min-w-0 items-center gap-1 text-xs text-muted hover:text-fg hover:underline">
        <Icon name="external" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{href.replace(/^https?:\/\//i, '').replace(/\/$/, '')}</span>{fromAd && <span className="shrink-0 text-muted/70">(do anúncio)</span>}
      </a>
      <button type="button" aria-label={copied ? 'Link copiado' : 'Copiar link da página'} title={copied ? 'Copiado' : 'Copiar link'}
              onClick={() => { void navigator.clipboard.writeText(href); setCopied(true); setTimeout(() => setCopied(false), 1400) }}
              className="grid h-10 w-10 shrink-0 md:h-7 md:w-7 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-fg">
        <Icon name={copied ? 'check' : 'copy'} className={`h-3.5 w-3.5 ${copied ? 'text-good' : ''}`} />
      </button>
    </span>
  )
}
