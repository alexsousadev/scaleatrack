'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { usePanel } from '../ui/ui'

type Item = { id: string; group: string; label: string; hint?: string; run: () => void }
export type PaletteLink = { href: string; label: string }

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function CommandPalette({ links }: { links: PaletteLink[] }) {
  const router = useRouter()
  const { dashboardId } = usePanel()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ offers: any[]; campaigns: any[]; orders: any[] }>({ offers: [], campaigns: [], orders: [] })
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o) }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  useEffect(() => { if (open) { setQ(''); setActive(0); requestAnimationFrame(() => input.current?.focus()) } }, [open])

  useEffect(() => {
    const term = q.trim()
    if (!open || !dashboardId || term.length < 2) { setFound({ offers: [], campaigns: [], orders: [] }); return }
    const ctl = new AbortController()
    const t = window.setTimeout(() => {
      fetch(`/api/search?${new URLSearchParams({ dashboardId, q: term })}`, { signal: ctl.signal }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setFound(j) }).catch(() => {})
    }, 200)
    return () => { window.clearTimeout(t); ctl.abort() }
  }, [q, open, dashboardId])

  const items = useMemo<Item[]>(() => {
    const go = (href: string) => () => router.push(href)
    const actions: Item[] = [
      ...links.map((l) => ({ id: `go-${l.href}`, group: 'Ir para', label: l.label, run: go(l.href) })),
      { id: 'private', group: 'Ações', label: 'Alternar modo privado', run: () => { try { localStorage.setItem('rt_private', localStorage.getItem('rt_private') === '1' ? '0' : '1') } catch {} window.dispatchEvent(new Event('scaletrack:private')) } },
      { id: 'sync', group: 'Ações', label: 'Sincronizar Meta agora', run: () => {
        void fetch('/api/integrations/sync-meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, days: 3 }) }).then(() => window.dispatchEvent(new Event('scaletrack:meta-sync'))).catch(() => {})
      } },
    ]
    const k = norm(q.trim())
    const shown = k ? actions.filter((a) => norm(a.label).includes(k)) : actions
    return [
      ...found.offers.map((o): Item => ({ id: `o-${o.id}`, group: 'Ofertas', label: o.name, run: go(`/ofertas?id=${o.id}`) })),
      ...found.campaigns.map((c): Item => ({ id: `c-${c.id}`, group: 'Campanhas', label: c.name, run: go(`/anuncios?aba=meta`) })),
      ...found.orders.map((o): Item => ({ id: `p-${o.id}`, group: 'Pedidos', label: o.name, hint: o.externalId, run: go(`/pedidos?pedido=${o.id}`) })),
      ...shown,
    ]
  }, [q, found, links, router, dashboardId])

  useEffect(() => setActive(0), [items.length])
  useEffect(() => { document.getElementById(`cmd-${active}`)?.scrollIntoView({ block: 'nearest' }) }, [active])

  if (!open) return null
  const pick = (i: Item | undefined) => { if (!i) return; setOpen(false); i.run() }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(items[active]) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
      <div role="dialog" aria-modal="true" aria-label="Busca rápida" onKeyDown={onKey} className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-panel shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ofertas, campanhas, pedidos ou ações" aria-label="Buscar" role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-activedescendant={`cmd-${active}`} className="h-12 w-full border-b border-line bg-transparent px-4 text-sm outline-none" />
        <ul id="cmd-list" role="listbox" className="max-h-80 overflow-y-auto p-1">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nada encontrado.</li>}
          {items.map((it, i) => (
            <li key={it.id} id={`cmd-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => pick(it)}
                className={`flex h-10 cursor-pointer items-center gap-3 rounded-md px-3 text-sm ${i === active ? 'bg-line' : ''}`}>
              <span className="w-20 shrink-0 text-xs text-muted">{it.group}</span>
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              {it.hint && <span className="shrink-0 text-xs text-muted">{it.hint}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
