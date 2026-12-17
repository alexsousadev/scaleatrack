'use client'

import { useState } from 'react'
import Icon from '../../components/icons'
import type { Offer } from './types'

/** Uma, varias ou todas as ofertas. Nulo: ainda nao escolheu; lista vazia: todas. */
export default function OfferPicker({ offers, value, onChange }: { offers: Offer[]; value: string[] | null; onChange: (v: string[] | null) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const flat = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const shown = offers.filter((o) => flat(o.name).includes(flat(search)))
  const picked = offers.filter((o) => value?.includes(o.id))
  const toggle = (id: string) => {
    const next = value?.includes(id) ? value.filter((x) => x !== id) : [...(value ?? []), id]
    // Desmarcar a ultima nao pode virar "todas" sem a pessoa pedir.
    onChange(next.length ? next : null)
  }
  const row = 'flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-panel-2'
  return (
    <div className="space-y-2">
      <span id="rule-offers" className="block text-xs text-muted">Ofertas</span>
      <button type="button" aria-labelledby="rule-offers rule-offers-value" aria-expanded={open} onClick={() => setOpen(!open)} className="field flex w-full items-center justify-between gap-3 text-left">
        <span id="rule-offers-value" className="truncate">{!value ? 'Escolha uma ou mais ofertas' : !value.length ? 'Todas as ofertas' : picked.length === 1 ? picked[0].name : `${picked.length} ofertas`}</span>
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="rounded-md border border-line bg-ink p-1">
          {offers.length > 8 && <input type="search" aria-label="Buscar oferta" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} placeholder="Buscar oferta" className="field mb-1 w-full" />}
          <div className="max-h-56 overflow-y-auto">
            {!search && <label className={row}><input type="checkbox" checked={value?.length === 0} onChange={(e) => onChange(e.target.checked ? [] : null)} className="h-4 w-4 shrink-0 accent-[var(--brand)]" /><span>Todas as ofertas<span className="block text-xs text-muted">Inclui campanhas sem oferta e as que você criar depois</span></span></label>}
            {shown.map((o) => <label key={o.id} className={row}><input type="checkbox" checked={!!value?.includes(o.id)} onChange={() => toggle(o.id)} className="h-4 w-4 shrink-0 accent-[var(--brand)]" /><span className="min-w-0 break-words">{o.name}</span></label>)}
            {!shown.length && <p className="px-3 py-2 text-sm text-muted">Nenhuma oferta com esse nome.</p>}
          </div>
        </div>
      )}
      {!open && picked.length > 1 && (
        <ul className="flex flex-wrap gap-1.5">{picked.map((o) => <li key={o.id} className="tag max-w-full bg-panel-2 pr-1"><span className="truncate">{o.name}</span><button type="button" aria-label={`Tirar ${o.name}`} onClick={() => toggle(o.id)} className="p-1 text-muted hover:text-fg"><Icon name="close" className="h-3 w-3" /></button></li>)}</ul>
      )}
    </div>
  )
}
