'use client'

import Link from 'next/link'
import { errMessage } from '@/lib/errors'
import { useEffect, useRef, useState } from 'react'
import Icon from '../ui/icons'
import { Field, Modal, usePanel } from '../ui/ui'

export const COLORS = ['#4d8dff', '#22c3a6', '#f0b429', '#f0627a', '#a67cf5', '#f58a42']
export const colorOf = (d?: { color?: string | null } | null) => d?.color || COLORS[0]
const Dot = ({ color }: { color: string }) => <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Cor" className="flex gap-1">
      {COLORS.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={`Cor ${i + 1}`} onClick={() => onChange(c)} className="rounded-full p-2.5 md:p-1.5">
          <span className={`block h-6 w-6 rounded-full ${value === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
        </button>
      ))}
    </div>
  )
}

export function NewOperation({ onClose }: { onClose: () => void }) {
  const { dashboards, dashboardId, setDashboardId, reloadDashboards } = usePanel()
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[dashboards.length % COLORS.length])
  const [copyMeta, setCopyMeta] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Dê um nome para a operação.')
    setBusy(true)
    setError('')
    const post = (url: string, body: object) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
    try {
      const j = await post('/api/dashboards', { name, color })
      if (j.error) throw new Error(j.error)
      if (copyMeta) await post('/api/integrations/accounts', { dashboardId: j.id, copyFrom: dashboardId })
      await reloadDashboards()
      setDashboardId(j.id)
      onClose()
    } catch (err) {
      setError(errMessage(err) || 'Não foi possível criar a operação.')
      setBusy(false)
    }
  }

  return (
    <Modal title="Nova operação" onClose={onClose}>
      <form onSubmit={create} className="space-y-4">
        <p className="text-sm text-muted">Cada operação tem as próprias vendas, webhooks, pixel e contas de anúncio.</p>
        <Field label="Nome"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ex: Espanhol" className="field w-full" /></Field>
        <div className="space-y-2"><span className="block text-xs text-muted">Cor</span><ColorPicker value={color} onChange={setColor} /></div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={copyMeta} onChange={(e) => setCopyMeta(e.target.checked)} />
          <span>Usar a mesma conexão da Meta<span className="block text-xs text-muted">As contas entram desligadas. Ligue só as desta operação.</span></span>
        </label>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button disabled={busy} className="btn btn-primary">{busy ? 'Criando...' : 'Criar operação'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function OperationSwitcher() {
  const { dashboards, dashboardId, setDashboardId } = usePanel()
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const current = dashboards.find((d) => d.id === dashboardId)

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [open])

  if (!current) return <div className="skeleton h-12" />
  const item = 'flex h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm hover:bg-line/60'
  return (
    <div ref={root} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Operação: ${current.name}. Trocar`}
              className="flex h-12 w-full items-center gap-3 rounded-lg border border-line bg-panel px-3 text-left transition-colors hover:bg-panel-2">
        <Dot color={colorOf(current)} />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-xs text-muted">Operação</span>
          <span className="block truncate text-sm font-medium">{current.name}</span>
        </span>
        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 rounded-lg border border-line bg-panel-2 p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)] md:right-auto md:w-64">
          <div className="max-h-64 overflow-y-auto">
            {dashboards.map((d) => (
              <button key={d.id} onClick={() => { setDashboardId(d.id); setOpen(false) }} aria-current={d.id === dashboardId} className={item}>
                <Dot color={colorOf(d)} />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                {Number(d.is_default) === 1 && <span className="text-xs text-muted">Padrão</span>}
                {d.id === dashboardId && <Icon name="check" className="h-4 w-4 text-brand" />}
              </button>
            ))}
          </div>
          <div className="mt-1 border-t border-line pt-1">
            <button onClick={() => { setOpen(false); setCreating(true) }} className={item}><Icon name="plus" /> Nova operação</button>
            <Link href="/configuracoes?aba=operacoes" onClick={() => setOpen(false)} className={item}><Icon name="settings" /> Gerenciar operações</Link>
          </div>
        </div>
      )}
      {creating && <NewOperation onClose={() => setCreating(false)} />}
    </div>
  )
}
