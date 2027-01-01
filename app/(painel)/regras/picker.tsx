'use client'

import { useId, useState } from 'react'
import Icon from '../../components/ui/icons'

export type Item = { id: string; name: string; note?: string }

/** Um, varios ou todos. Nulo: ainda nao escolheu; lista vazia: todos. */
export default function Picker({ label, items, value, onChange, all, allNote, placeholder, many, search: searchLabel, empty }: {
  label: string; items: Item[]; value: string[] | null; onChange: (v: string[] | null) => void
  all: string; allNote: string; placeholder: string; many: string; search: string; empty: string
}) {
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const flat = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const shown = items.filter((o) => flat(o.name).includes(flat(search)))
  const picked = items.filter((o) => value?.includes(o.id))
  const toggle = (id: string) => {
    const next = value?.includes(id) ? value.filter((x) => x !== id) : [...(value ?? []), id]
    // Desmarcar o ultimo nao pode virar "todos" sem a pessoa pedir.
    onChange(next.length ? next : null)
  }
  const row = 'flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-panel-2'
  const box = 'h-4 w-4 shrink-0 accent-[var(--brand)]'
  return (
    <div className="space-y-2">
      <span id={`${uid}l`} className="block text-xs text-muted">{label}</span>
      <button type="button" aria-labelledby={`${uid}l ${uid}v`} aria-expanded={open} onClick={() => setOpen(!open)} className="field flex w-full items-center justify-between gap-3 text-left">
        <span id={`${uid}v`} className="truncate">{!value ? placeholder : !value.length ? all : picked.length === 1 ? picked[0].name : `${picked.length} ${many}`}</span>
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="rounded-md border border-line bg-ink p-1">
          {items.length > 8 && <input type="search" aria-label={searchLabel} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} placeholder={searchLabel} className="field mb-1 w-full" />}
          <div className="max-h-56 overflow-y-auto">
            {!search && <label className={row}><input type="checkbox" checked={value?.length === 0} onChange={(e) => onChange(e.target.checked ? [] : null)} className={box} /><span>{all}<span className="block text-xs text-muted">{allNote}</span></span></label>}
            {shown.map((o) => <label key={o.id} className={row}><input type="checkbox" checked={!!value?.includes(o.id)} onChange={() => toggle(o.id)} className={box} /><span className="min-w-0 break-words">{o.name}{o.note && <span className="block text-xs text-muted">{o.note}</span>}</span></label>)}
            {!shown.length && <p className="px-3 py-2 text-sm text-muted">{search ? 'Nada com esse nome.' : empty}</p>}
          </div>
        </div>
      )}
      {!open && picked.length > 1 && (
        <ul className="flex flex-wrap gap-1.5">{picked.map((o) => <li key={o.id} className="tag max-w-full bg-panel-2 pr-1"><span className="truncate">{o.name}</span><button type="button" aria-label={`Tirar ${o.name}`} onClick={() => toggle(o.id)} className="p-1 text-muted hover:text-fg"><Icon name="close" className="h-3 w-3" /></button></li>)}</ul>
      )}
    </div>
  )
}
