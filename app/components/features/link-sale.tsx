'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Thumb, { type Media } from './ad-thumb'
import { clearCachedJson } from '../ui/cached-json'
import { CHANNEL_LABEL, type Channel } from '@/lib/organic/organic-links'
import Icon from '../ui/icons'
import { Modal, money, usePanel } from '../ui/ui'

type Campaign = { id: string; name: string; account: string; active: boolean; spend: number; offer: string | null; same: boolean }
type Adset = { id: string; name: string; status: string | null; ads: { id: string; name: string; status: string | null }[] }
type OrganicOption = { id: string; channel: Channel; placement: string; campaign: string; slug: string; offer: string | null }
export type Sale = { id: string; product: string; value: number }

async function api(url: string, body?: object) {
  const res = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const json = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(json?.error || 'Algo falhou. Tente novamente.')
  return json
}
/** Volta a venda para o que era antes do vinculo manual. */
export async function undoSaleLink(dashboardId: string, orderId: string) {
  await api('/api/orders/link', { dashboardId, orderId, undo: true })
  clearCachedJson()
  window.dispatchEvent(new Event('scaletrack:meta-sync'))
}

/** Venda que chegou sem rastreio: escolhe a campanha e depois o criativo (o conjunto vem junto). */
export default function LinkSale({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { dashboardId, currency } = usePanel()
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [adsets, setAdsets] = useState<Adset[] | null>(null)
  const [media, setMedia] = useState<Record<string, Media>>({})
  const [picked, setPicked] = useState<{ adsetId?: string; adId?: string }>({})
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<'ad' | 'organic'>('ad')
  const [links, setLinks] = useState<OrganicOption[] | null>(null)
  const [linkId, setLinkId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api(`/api/orders/link?${new URLSearchParams({ dashboardId, orderId: sale.id })}`).then((j) => setCampaigns(j.campaigns)).catch((e) => setError(e.message))
  }, [dashboardId, sale.id])

  useEffect(() => {
    if (kind !== 'organic' || links) return
    api(`/api/organic?${new URLSearchParams({ dashboardId })}`).then((j) => setLinks(j.links)).catch((e) => setError(e.message))
  }, [kind, links, dashboardId])

  useEffect(() => {
    if (!campaign) return
    let active = true
    setAdsets(null)
    api(`/api/offers/links?${new URLSearchParams({ dashboardId, campaignId: campaign.id })}`).then((j: { adsets: Adset[] }) => {
      if (!active) return
      setAdsets(j.adsets)
      const ads = j.adsets.flatMap((s) => s.ads.map((a) => a.id)).slice(0, 50)
      if (ads.length) api('/api/creatives/media', { dashboardId, ads }).then((m) => active && setMedia(m.media)).catch(() => {})
    }).catch((e) => active && setError(e.message))
    return () => { active = false }
  }, [campaign, dashboardId])

  async function save() {
    setBusy(true)
    setError('')
    try {
      await api('/api/orders/link', { dashboardId, orderId: sale.id, ...(kind === 'organic' ? { organicLinkId: linkId } : { campaignId: campaign!.id, ...picked }) })
      clearCachedJson()
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
      onClose()
    } catch (e) { setError(errMessage(e)); setBusy(false) }
  }

  const q = search.trim().toLowerCase()
  const rows = (campaigns ?? []).filter((c) => !q || [c.name, c.id, c.offer, c.account].some((v) => String(v || '').toLowerCase().includes(q)))
  const row = 'flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-panel-2/50'
  const status = (on: boolean, text: string) => <span className={on ? 'text-good' : ''}>{text}</span>

  return (
    <Modal wide title="Vincular venda a um anúncio" description={`${sale.product} · ${money(sale.value, currency)}`} onClose={onClose}
           footer={(kind === 'organic' ? !!linkId : campaign) && <button type="button" onClick={save} disabled={busy} className="btn btn-primary w-full sm:w-auto">{busy ? 'Vinculando...' : kind === 'organic' ? 'Vincular a este link' : picked.adId ? 'Vincular a este anúncio' : picked.adsetId ? 'Vincular só ao conjunto' : 'Vincular só à campanha'}</button>}>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="segmented" role="tablist" aria-label="Origem da venda">
        <button type="button" role="tab" aria-selected={kind === 'ad'} onClick={() => { setKind('ad'); setError('') }} className="segment">Anúncio</button>
        <button type="button" role="tab" aria-selected={kind === 'organic'} onClick={() => { setKind('organic'); setError('') }} className="segment">Link orgânico</button>
      </div>
      {kind === 'organic' ? (
        !links ? !error && <p role="status" className="py-8 text-center text-sm text-muted">Carregando links...</p> : (
          <ul className="max-h-[50dvh] divide-y divide-line/60 overflow-y-auto rounded-lg border border-line text-sm">
            {links.map((l) => (
              <li key={l.id}>
                <label className={row}>
                  <input type="radio" name="link-organico" checked={linkId === l.id} onChange={() => setLinkId(l.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{CHANNEL_LABEL[l.channel] ?? l.channel} · {l.placement}</span>
                    <span className="block truncate text-xs text-muted">{l.campaign}{l.offer && ` · ${l.offer}`}</span>
                  </span>
                </label>
              </li>
            ))}
            {links.length === 0 && <li className="px-4 py-8 text-center text-muted">Nenhum link orgânico criado. Crie em Ofertas, Configuração.</li>}
          </ul>
        )
      ) : !campaign ? <>
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input type="search" aria-label="Buscar campanha" placeholder="Buscar campanha, oferta ou conta" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full pl-9" />
        </div>
        {!campaigns ? !error && <p role="status" className="py-8 text-center text-sm text-muted">Carregando campanhas...</p> : (
          <ul className="max-h-[50dvh] divide-y divide-line/60 overflow-y-auto rounded-lg border border-line text-sm">
            {rows.slice(0, 80).map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => { setCampaign(c); setPicked({}) }} className={row}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium" title={c.name}>{c.name}</span>
                    <span className="block truncate text-xs text-muted">{status(c.active, c.active ? 'ligada' : 'desligada')}{c.account && ` · ${c.account}`}{c.spend > 0 && ` · gastou ${money(c.spend, currency)} no dia`}</span>
                  </span>
                  {c.same && <span className="tag shrink-0 rounded-full bg-brand/15 text-brand">Mesma oferta</span>}
                  <Icon name="chevron" className="h-4 w-4 shrink-0 -rotate-90 text-muted" />
                </button>
              </li>
            ))}
            {rows.length === 0 && <li className="px-4 py-8 text-center text-muted">Nenhuma campanha encontrada.</li>}
            {rows.length > 80 && <li className="px-4 py-3 text-center text-xs text-muted">Mostrando 80 de {rows.length}. Use a busca para achar as outras.</li>}
          </ul>
        )}
      </> : <>
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-sm"><span className="block text-xs text-muted">Campanha</span><span className="block truncate font-medium" title={campaign.name}>{campaign.name}</span></p>
          <button type="button" onClick={() => { setCampaign(null); setPicked({}); setError('') }} className="btn">Trocar</button>
        </div>
        {!adsets ? !error && <p role="status" className="py-8 text-center text-sm text-muted">Carregando criativos...</p> : adsets.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Nenhum conjunto sincronizado. Dá para vincular só à campanha.</p>
        ) : (
          <div className="max-h-[46dvh] overflow-y-auto rounded-lg border border-line text-sm">
            {adsets.map((s) => (
              <fieldset key={s.id} className="border-b border-line last:border-0">
                <legend className="sr-only">{s.name}</legend>
                <label className={`${row} bg-panel-2/40`}>
                  <input type="radio" name="alvo" checked={picked.adsetId === s.id && !picked.adId} onChange={() => setPicked({ adsetId: s.id })} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium" title={s.name}>{s.name}</span><span className="block text-xs text-muted">conjunto · {status(s.status === 'ACTIVE', s.status === 'ACTIVE' ? 'ligado' : 'desligado')}</span></span>
                </label>
                {s.ads.map((a) => (
                  <label key={a.id} className={`${row} pl-8 ${picked.adId === a.id ? 'bg-accent/10' : ''}`}>
                    <input type="radio" name="alvo" checked={picked.adId === a.id} onChange={() => setPicked({ adsetId: s.id, adId: a.id })} />
                    <Thumb media={media[a.id] ?? null} small className="h-12 w-12 shrink-0 rounded-md" />
                    <span className="min-w-0 flex-1"><span className="block truncate" title={a.name}>{a.name}</span><span className="block text-xs text-muted">anúncio · {status(a.status === 'ACTIVE', a.status === 'ACTIVE' ? 'ligado' : 'desligado')}</span></span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        )}
        <p className="text-xs text-muted">Escolha o anúncio. Se não souber qual foi, vincule só ao conjunto ou à campanha. Dá para desfazer em Vendas.</p>
      </>}
    </Modal>
  )
}
