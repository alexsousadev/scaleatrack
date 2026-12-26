'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { Field, Modal, money, num, usePanel, useQuery } from '../ui/ui'

type Campaign = { id: string; name: string; account: string; active: boolean; spend: number }
const NEW = 'new'

async function api(url: string, body?: object) {
  const res = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const json = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(json?.error || 'Algo falhou. Tente novamente.')
  return json
}

/** "Sem oferta identificada": marca as campanhas soltas e liga todas de uma vez. */
export default function LinkLoose({ onClose }: { onClose: () => void }) {
  const query = useQuery()
  const { dashboardId } = usePanel()
  const [data, setData] = useState<{ currency: string; campaigns: Campaign[] } | null>(null)
  const [offers, setOffers] = useState<{ id: string; name: string }[]>([])
  const [marked, setMarked] = useState<Set<string>>(new Set())
  const [offer, setOffer] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([api(`/api/offers/loose?${query}`), api(`/api/offers?dashboardId=${dashboardId}`)])
      .then(([l, o]) => { if (active) { setData(l); setOffers(o.offers) } })
      .catch((e) => active && setError(e.message))
    return () => { active = false }
  }, [query, dashboardId, reload])

  const rows = data?.campaigns ?? []
  const all = rows.length > 0 && marked.size === rows.length
  const ready = marked.size > 0 && (offer === NEW ? !!name.trim() : !!offer)

  async function save() {
    setBusy(true)
    setError('')
    try {
      let offerId = offer
      if (offer === NEW) {
        offerId = (await api('/api/offers', { dashboardId, name })).id
        // Se o vinculo falhar, tentar de novo nao cria outra oferta igual.
        setOffers((o) => [{ id: offerId, name: name.trim() }, ...o])
        setOffer(offerId)
      }
      await api('/api/offers/links', { dashboardId, offerId, objectIds: [...marked], level: 'campaign', on: true })
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
      if (all) return onClose()
      // Sobrou campanha: segue aberta para a proxima oferta.
      setMarked(new Set()); setOffer(''); setName(''); setReload((v) => v + 1)
    } catch (e) { setError(errMessage(e)) }
    setBusy(false)
  }
  const toggle = (id: string) => setMarked((m) => { const next = new Set(m); if (!next.delete(id)) next.add(id); return next })

  return (
    <Modal wide title="Campanhas sem oferta" description="Marque as campanhas e escolha a oferta. O gasto e as vendas delas passam para a oferta." onClose={onClose}
           footer={rows.length > 0 && <button type="button" onClick={save} disabled={!ready || busy} className="btn btn-primary w-full sm:w-auto">{busy ? 'Vinculando...' : marked.size ? `Vincular ${num(marked.size)} ${marked.size === 1 ? 'campanha' : 'campanhas'}` : 'Vincular'}</button>}>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {!data ? !error && <p role="status" className="py-8 text-center text-sm text-muted">Carregando...</p> : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">Nenhuma campanha com gasto sem oferta neste período.</p>
      ) : <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vincular à oferta">
            <select value={offer} onChange={(e) => setOffer(e.target.value)} className="field w-full">
              <option value="">Escolha a oferta</option>
              {offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              <option value={NEW}>Criar oferta nova</option>
            </select>
          </Field>
          {offer === NEW && <Field label="Nome da oferta nova"><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="field w-full" /></Field>}
        </div>
        <div className="overflow-hidden rounded-lg border border-line text-sm">
          <label className="flex cursor-pointer items-center gap-3 border-b border-line bg-panel-2/40 px-3 py-2.5">
            <input type="checkbox" checked={all} onChange={() => setMarked(all ? new Set() : new Set(rows.map((r) => r.id)))} />
            <span className="flex-1 font-medium">Marcar todas</span>
            <span className="text-xs text-muted">{num(rows.length)} {rows.length === 1 ? 'campanha' : 'campanhas'}</span>
          </label>
          <ul className="max-h-[42dvh] divide-y divide-line/60 overflow-y-auto">
            {rows.map((c) => (
              <li key={c.id}>
                <label className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-panel-2/50 ${marked.has(c.id) ? 'bg-accent/10' : ''}`}>
                  <input type="checkbox" checked={marked.has(c.id)} onChange={() => toggle(c.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={c.name}>{c.name}</span>
                    <span className="block truncate text-xs text-muted"><span className={c.active ? 'text-good' : ''}>{c.active ? 'ativa' : 'parada'}</span>{c.account && ` · ${c.account}`}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-warn">{money(c.spend, data.currency)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      </>}
    </Modal>
  )
}
