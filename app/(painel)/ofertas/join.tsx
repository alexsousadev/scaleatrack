'use client'

import { useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { Modal, num } from '../../components/ui/ui'
import { sendOffer, type OfferRow, type OffersData } from './shared'

const SMALL = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'em', 'para', 'por', 'con', 'com', 'sin', 'sem', 'bono', 'bonos', 'bonus', 'pacote', 'paquete', 'completo', 'visual'])
/** Palavras que dizem o tema. Numeros e bonus ficam de fora: e o que muda entre pacotes. */
const words = (name: string) => new Set(name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^\d+$/.test(w) && !SMALL.has(w)))
function alike(a: string, b: string) {
  const x = words(a), y = words(b)
  const same = [...x].filter((w) => y.has(w)).length
  return same >= 2 && same / Math.min(x.size, y.size) >= 0.75
}

type Item = { key: string; kind: 'offer' | 'product'; id: string; name: string; detail: string; similar: boolean }

/** Ofertas e produtos soltos que podem ser juntados a esta, os parecidos primeiro. */
export function joinable(offer: OfferRow, data: OffersData): Item[] {
  const taken = new Set(data.offers.flatMap((o) => o.products))
  const items: Item[] = [
    ...data.offers.filter((o) => o.id !== offer.id).map((o) => ({ key: `o${o.id}`, kind: 'offer' as const, id: o.id, name: o.name, detail: 'oferta cadastrada', similar: alike(offer.name, o.name) })),
    ...data.products.filter((p) => !p.bump && !taken.has(p.name)).map((p) => ({ key: `p${p.name}`, kind: 'product' as const, id: p.name, name: p.name, detail: `produto sem oferta · ${num(p.sales)} ${p.sales === 1 ? 'venda' : 'vendas'}`, similar: alike(offer.name, p.name) })),
  ]
  return items.sort((a, b) => Number(b.similar) - Number(a.similar))
}

/** Mesmo produto vendido em pacotes diferentes: tudo passa a contar em uma oferta so. Da para separar depois. */
export default function JoinOffers({ offer, data, dashboardId, onClose, onSaved }: { offer: OfferRow; data: OffersData; dashboardId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const items = joinable(offer, data)
  const [marked, setMarked] = useState<Set<string>>(() => new Set(items.filter((i) => i.similar).map((i) => i.key)))
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picked = items.filter((i) => marked.has(i.key))
  const rows = items.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()))
  const joined = [...offer.merged.map((m) => ({ id: m.id, name: m.name, body: { splitId: m.id } })), ...offer.linked.map((p) => ({ id: p, name: p, body: { removeProduct: p } }))]
  const losesPixel = !!offer.pixel && picked.some((i) => data.offers.find((o) => o.id === i.id)?.pixel)

  async function send(body: Record<string, unknown>, close: boolean) {
    setBusy(true)
    setError('')
    try {
      await sendOffer('PATCH', { dashboardId, id: offer.id, ...body })
      await onSaved()
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
      if (close) return onClose()
    } catch (e) { setError(errMessage(e)) }
    setBusy(false)
  }
  const toggle = (key: string) => setMarked((m) => { const next = new Set(m); if (!next.delete(key)) next.add(key); return next })

  return (
    <Modal wide title="Juntar ofertas iguais" description={`Tudo o que você marcar passa a contar em "${offer.name}".`} onClose={onClose}
           footer={<button type="button" disabled={!picked.length || busy} onClick={() => send({ mergeIds: picked.filter((i) => i.kind === 'offer').map((i) => i.id), addProducts: picked.filter((i) => i.kind === 'product').map((i) => i.id) }, true)} className="btn btn-primary w-full sm:w-auto">{busy ? 'Salvando...' : picked.length ? `Juntar ${num(picked.length)}` : 'Juntar'}</button>}>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {joined.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">Já juntas</h3>
          <ul className="mt-2 divide-y divide-line/60 text-sm">
            {joined.map((j) => (
              <li key={j.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1 truncate" title={j.name}>{j.name}</span><button type="button" disabled={busy} onClick={() => send(j.body, false)} className="btn">Separar</button></li>
            ))}
          </ul>
        </div>
      )}
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input type="search" aria-label="Buscar" placeholder="Buscar oferta ou produto" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full pl-9" />
      </div>
      <ul className="max-h-[40dvh] divide-y divide-line/60 overflow-y-auto rounded-lg border border-line text-sm">
        {rows.map((i) => (
          <li key={i.key}>
            <label className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-panel-2/50 ${marked.has(i.key) ? 'bg-accent/10' : ''}`}>
              <input type="checkbox" checked={marked.has(i.key)} onChange={() => toggle(i.key)} />
              <span className="min-w-0 flex-1"><span className="block truncate" title={i.name}>{i.name}</span><span className="block text-xs text-muted">{i.detail}</span></span>
              {i.similar && <span className="tag shrink-0 rounded-full bg-brand/15 text-brand">Parecida</span>}
            </label>
          </li>
        ))}
        {rows.length === 0 && <li className="px-4 py-8 text-center text-muted">Nada encontrado.</li>}
      </ul>
      <p className="text-xs text-muted">Vendas, gasto e campanhas são somados. Dá para separar depois.{losesPixel && ' As duas têm pixel: enquanto estiverem juntas, vale só o desta oferta.'}</p>
    </Modal>
  )
}
