'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { extractFacebookPageId, filterLaunchPages, type LaunchPageOption } from '@/lib/launch'
import Icon from '../../components/icons'

export default function PagePicker({
  value,
  pages,
  disabled = false,
  loading = false,
  onChange,
}: {
  value: string
  pages: LaunchPageOption[]
  disabled?: boolean
  loading?: boolean
  onChange: (pageId: string, instagramId: string) => void
}) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const selected = pages.find((p) => p.id === value)
  const filtered = useMemo(() => filterLaunchPages(pages, query), [pages, query])
  const pastedId = useMemo(() => {
    const id = extractFacebookPageId(query)
    return id && !pages.some((p) => p.id === id) ? id : null
  }, [query, pages])

  const entries = useMemo(() => {
    const list: { kind: 'custom' | 'page'; id: string; name: string; instagramId: string; used: boolean }[] = []
    if (pastedId) list.push({ kind: 'custom', id: pastedId, name: `Usar página com ID ${pastedId}`, instagramId: '', used: false })
    for (const p of filtered) list.push({ kind: 'page', id: p.id, name: p.name, instagramId: p.instagramId, used: p.used })
    return list
  }, [pastedId, filtered])

  useEffect(() => {
    if (!open) return
    setActiveIndex(0)
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  useEffect(() => {
    if (open) setActiveIndex(0)
  }, [query, open])

  useEffect(() => {
    if (!open) return
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  function choose(pageId: string, instagramId: string) {
    onChange(pageId, instagramId)
    setOpen(false)
    setQuery('')
    triggerRef.current?.focus()
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      setQuery('')
      triggerRef.current?.focus()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (entries.length) setActiveIndex((i) => (i + 1) % entries.length)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (entries.length) setActiveIndex((i) => (i - 1 + entries.length) % entries.length)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const hit = entries[activeIndex] ?? entries[0]
      if (hit) choose(hit.id, hit.instagramId)
    }
  }

  const label = selected ? selected.name : value ? `Página ${value}` : loading ? 'Carregando...' : 'Escolha a página'

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listId}
        disabled={disabled}
        onClick={() => { if (!disabled) setOpen((v) => !v) }}
        className="field flex w-full items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className={`truncate ${!selected && !value ? 'text-muted' : ''}`}>{label}</span>
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line bg-panel shadow-xl">
          <div className="border-b border-line p-2">
            <div className="relative">
              <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Pesquisar por nome ou colar ID/link..."
                aria-label="Pesquisar página do Facebook"
                className="field w-full pl-8"
              />
            </div>
          </div>

          <ul id={listId} role="listbox" className="max-h-64 overflow-y-auto divide-y divide-line/40 p-1">
            {entries.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-muted">
                Nenhuma página encontrada para “{query}”.
              </li>
            ) : (
              entries.map((entry, idx) => {
                const isSelected = entry.id === value
                const isActive = idx === activeIndex
                return (
                  <li key={`${entry.kind}:${entry.id}`} role="option" aria-selected={isSelected}>
                    <button
                      ref={(el) => { itemRefs.current[idx] = el }}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => choose(entry.id, entry.instagramId)}
                      className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${isActive ? 'bg-panel-2' : 'hover:bg-panel-2'}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className={`truncate text-sm font-medium ${entry.kind === 'custom' ? 'text-brand' : 'text-fg'}`}>{entry.name}</span>
                          {entry.used && <span className="tag shrink-0 bg-brand/15 text-brand">Recente</span>}
                        </span>
                        <span className="block font-mono text-[11px] tabular-nums text-muted">ID {entry.id}</span>
                      </span>
                      {isSelected && <Icon name="check" className="h-4 w-4 text-brand" />}
                    </button>
                  </li>
                )
              })
            )}
          </ul>

          <p className="border-t border-line bg-ink/50 px-3 py-2 text-[11px] text-muted">
            Página nova não apareceu? Atualize a lista (↻), cole o ID dela acima ou atribua a página ao usuário do token na BM.
          </p>
        </div>
      )}
    </div>
  )
}
