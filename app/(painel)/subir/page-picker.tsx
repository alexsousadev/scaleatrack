'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { extractFacebookPageId, filterLaunchPages, type LaunchPageOption } from '@/lib/launch/launch'
import Icon from '../../components/ui/icons'

export default function PagePicker({
  value,
  pages,
  disabled = false,
  loading = false,
  onChange,
  onSavePage,
  onRemoveSavedPage,
}: {
  value: string
  pages: LaunchPageOption[]
  disabled?: boolean
  loading?: boolean
  onChange: (pageId: string, instagramId: string) => void
  onSavePage?: (input: { id: string; name: string }) => Promise<void>
  onRemoveSavedPage?: (id: string) => Promise<void>
}) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const [adding, setAdding] = useState(false)
  const [draftId, setDraftId] = useState('')
  const [draftName, setDraftName] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const selected = pages.find((p) => p.id === value)
  const filtered = useMemo(() => filterLaunchPages(pages, query), [pages, query])
  const pastedId = useMemo(() => {
    const id = extractFacebookPageId(query)
    return id && !pages.some((p) => p.id === id) ? id : null
  }, [query, pages])

  const entries = useMemo(() => {
    const list: { kind: 'custom' | 'page'; id: string; name: string; instagramId: string; used: boolean; personal: boolean; saved: boolean }[] = []
    if (pastedId) list.push({ kind: 'custom', id: pastedId, name: `Usar página com ID ${pastedId}`, instagramId: '', used: false, personal: false, saved: false })
    for (const p of filtered) {
      list.push({ kind: 'page', id: p.id, name: p.name, instagramId: p.instagramId, used: p.used, personal: !!p.personal, saved: !!p.saved })
    }
    return list
  }, [pastedId, filtered])

  useEffect(() => {
    if (!open) {
      setAdding(false)
      setSaveError('')
      return
    }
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

  function openAddForm() {
    setDraftId(pastedId || extractFacebookPageId(query) || '')
    setDraftName('')
    setSaveError('')
    setAdding(true)
  }

  async function submitAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!onSavePage) return
    setSaving(true)
    setSaveError('')
    try {
      await onSavePage({ id: draftId, name: draftName })
      setAdding(false)
      setDraftId('')
      setDraftName('')
      setQuery('')
      setOpen(false)
      triggerRef.current?.focus()
    } catch (err) {
      setSaveError(errMessage(err) || 'Não foi possível salvar a página.')
    } finally {
      setSaving(false)
    }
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
                          {entry.personal && <span className="tag shrink-0 bg-panel-2 text-muted">Pessoal</span>}
                          {entry.saved && <span className="tag shrink-0 bg-good/15 text-good">Salva</span>}
                        </span>
                        <span className="block font-mono text-[11px] tabular-nums text-muted">ID {entry.id}</span>
                      </span>
                      {entry.saved && onRemoveSavedPage && (
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label={`Remover página salva ${entry.name}`}
                          title="Remover página salva"
                          onClick={(e) => {
                            e.stopPropagation()
                            void onRemoveSavedPage(entry.id)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              e.stopPropagation()
                              void onRemoveSavedPage(entry.id)
                            }
                          }}
                          className="grid h-6 w-6 shrink-0 place-items-center rounded text-muted hover:bg-bad/15 hover:text-bad"
                        >
                          <Icon name="close" className="h-3.5 w-3.5" />
                        </span>
                      )}
                      {isSelected && <Icon name="check" className="h-4 w-4 shrink-0 text-brand" />}
                    </button>
                  </li>
                )
              })
            )}
          </ul>

          <div className="border-t border-line bg-ink/50 px-3 py-2 space-y-2">
            {onSavePage && (
              adding ? (
                <form onSubmit={submitAdd} className="space-y-2">
                  <div className="text-[11px] font-medium text-fg">Salvar página pessoal</div>
                  <input
                    value={draftId}
                    onChange={(e) => setDraftId(e.target.value)}
                    placeholder="ID ou link da página (ex.: 1551837424679658)"
                    aria-label="ID ou link da página"
                    className="field w-full text-xs"
                  />
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Nome da página (ex.: Diego Herrera)"
                    aria-label="Nome da página"
                    className="field w-full text-xs"
                  />
                  {saveError && <p role="alert" className="text-[11px] text-bad">{saveError}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => { setAdding(false); setSaveError('') }} className="btn py-1 text-xs">Cancelar</button>
                    <button type="submit" disabled={saving} className="btn btn-primary py-1 text-xs">{saving ? 'Salvando...' : 'Salvar e usar'}</button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={openAddForm}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
                >
                  <Icon name="plus" className="h-3.5 w-3.5" /> Salvar página pessoal (ID + nome)
                </button>
              )
            )}
            <p className="text-[11px] text-muted">
              Página nova não apareceu? Atualize a lista (↻), cole o ID acima ou salve ela aqui com nome.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
