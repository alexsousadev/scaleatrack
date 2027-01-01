'use client'

import { useEffect, useState } from 'react'
import { Modal, usePanel } from '../../components/ui/ui'

export type PreviewTarget = { id: string; level: 'campaign' | 'adset' | 'ad'; name: string }
type Ad = { id: string; name: string; accountId: string }

const FORMATS = [
  { id: 'MOBILE_FEED_STANDARD', label: 'Feed celular', width: 335, height: 560 },
  { id: 'DESKTOP_FEED_STANDARD', label: 'Feed desktop', width: 540, height: 690 },
  { id: 'INSTAGRAM_STANDARD', label: 'Instagram', width: 335, height: 560 },
  { id: 'INSTAGRAM_STORY', label: 'Story', width: 335, height: 590 },
  { id: 'INSTAGRAM_REELS', label: 'Reels', width: 335, height: 590 },
]

const ask = async (query: Record<string, string>) => {
  const res = await fetch(`/api/creatives/preview?${new URLSearchParams(query)}`).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok || !j) throw new Error(j?.error || 'Não foi possível abrir a prévia. Tente novamente.')
  return j
}

/** O anuncio como aparece para quem ve, gerado pela propria Meta. */
export default function AdPreview({ target, onClose }: { target: PreviewTarget; onClose: () => void }) {
  const { dashboardId } = usePanel()
  const [ads, setAds] = useState<Ad[]>([])
  const [picked, setPicked] = useState('')
  const [format, setFormat] = useState(FORMATS[0])
  /** Guarda cada previa aberta: voltar a um formato e na hora. */
  const [sources, setSources] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const key = `${picked}:${format.id}`
  const src = sources[key]
  const ad = ads.find((a) => a.id === picked)

  useEffect(() => {
    let active = true
    ask({ dashboardId, level: target.level, id: target.id })
      .then((j) => { if (active) { setAds(j.ads); setPicked(j.ads[0].id) } })
      .catch((e) => active && setError(e.message))
    return () => { active = false }
  }, [dashboardId, target])

  useEffect(() => {
    if (!picked || src) return
    let active = true
    setError('')
    ask({ dashboardId, level: 'ad', id: picked, format: format.id })
      .then((j) => active && setSources((s) => ({ ...s, [key]: j.src })))
      .catch((e) => active && setError(e.message))
    return () => { active = false }
  }, [dashboardId, picked, format, key, src])

  return (
    <Modal wide title={ad?.name || target.name} description="Como o anúncio aparece para quem vê. A prévia vem da Meta na hora." onClose={onClose}
           footer={ad && <a href={`https://adsmanager.facebook.com/adsmanager/manage/ads?act=${ad.accountId}&selected_ad_ids=${ad.id}`} target="_blank" rel="noreferrer" className="btn">Abrir no gerenciador</a>}>
      {ads.length > 1 && (
        <select aria-label="Anúncio" value={picked} onChange={(e) => { setPicked(e.target.value); setError('') }} className="field w-full">
          {ads.map((a, i) => <option key={a.id} value={a.id}>{a.name} ({i + 1} de {ads.length})</option>)}
        </select>
      )}
      <div role="group" aria-label="Formato" className="flex flex-wrap gap-2">
        {FORMATS.map((f) => <button key={f.id} type="button" aria-pressed={f.id === format.id} onClick={() => { setFormat(f); setError('') }} className={`btn ${f.id === format.id ? 'btn-primary' : ''}`}>{f.label}</button>)}
      </div>
      <div className="grid min-h-[20rem] place-items-center overflow-x-auto rounded-lg border border-line bg-ink p-2">
        {error ? <p role="alert" className="max-w-sm p-6 text-center text-sm text-bad">{error}</p>
          : src ? <iframe key={key} src={src} title={`Prévia em ${format.label}`} width={format.width} height={format.height} allow="autoplay" referrerPolicy="no-referrer"
                          sandbox="allow-scripts allow-same-origin allow-popups" className="max-w-full rounded-md bg-white" />
          : <p role="status" className="text-sm text-muted">Carregando a prévia...</p>}
      </div>
      {src && !error && <p className="text-sm text-muted">Ficou em branco? A Meta ainda está montando. Story e Reels podem levar uns 20 segundos.</p>}
    </Modal>
  )
}
