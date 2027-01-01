'use client'

import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/ui/icons'

export type Option = { id: string; name: string }

/** Lista com busca. Valor vazio = todos. */
export default function Picker({ label, all, value, options, onChange }: { label: string; all: string; value: string; options: Option[]; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const pick = (id: string) => { onChange(id); setOpen(false); setSearch(''); trigger.current?.focus() }
  const current = options.find((o) => o.id === value)
  const q = search.trim().toLowerCase()
  const rows = options.filter((o) => o.name.toLowerCase().includes(q))
  const item = 'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-panel focus-visible:bg-panel'

  return (
    <div ref={box} className="relative min-w-0" onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); trigger.current?.focus() } }}>
      <button ref={trigger} type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="field flex w-full items-center gap-2 text-left">
        <span className="shrink-0 text-muted">{label}</span>
        <span className="min-w-0 flex-1 truncate" title={current?.name}>{current?.name ?? all}</span>
        <Icon name="chevron" className="h-4 w-4 text-muted" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-line bg-panel-2 p-2 shadow-xl">
          <input autoFocus type="search" aria-label={`Buscar em ${label}`} placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full" />
          <ul className="mt-2 max-h-64 overflow-y-auto">
            {!q && <li><button type="button" aria-pressed={!value} onClick={() => pick('')} className={item}><Icon name="check" className={`h-4 w-4 text-brand ${value ? 'invisible' : ''}`} />{all}</button></li>}
            {rows.map((o) => (
              <li key={o.id}><button type="button" aria-pressed={o.id === value} onClick={() => pick(o.id)} className={item}>
                <Icon name="check" className={`h-4 w-4 text-brand ${o.id === value ? '' : 'invisible'}`} /><span className="min-w-0 break-words">{o.name}</span>
              </button></li>
            ))}
            {rows.length === 0 && <li className="px-2 py-4 text-center text-sm text-muted">Nada encontrado.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
