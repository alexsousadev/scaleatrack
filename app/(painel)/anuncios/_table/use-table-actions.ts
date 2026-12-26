import { clearCachedJson } from '../../../components/ui/cached-json'
import { useState } from 'react'
import { decimal, money } from '../../../components/ui/ui'

export function useTableActions({ dashboardId, currency, setChanged, setSelected, picked, onStatusChange }: {
  dashboardId: string
  currency: string
  setChanged: React.Dispatch<React.SetStateAction<Record<string, Record<string, any>>>>
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>
  picked: any[]
  onStatusChange?: () => void
}) {
  const [switching, setSwitching] = useState<Set<string>>(new Set())
  const [asking, setAsking] = useState<any>(null)
  const [copying, setCopying] = useState<any>(null)
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; undo?: any } | null>(null)
  const [pausing, setPausing] = useState(false)
  const [editing, setEditing] = useState<{ row: any; kind: 'budget' | 'bid'; from: number; text: string; saving: boolean; error: string } | null>(null)

  function notifyStatusChange() {
    clearCachedJson('/api/metrics/campaigns')
    clearCachedJson('/api/metrics/summary')
    clearCachedJson('/api/offers/results')
    onStatusChange?.()
  }

  async function turn(row: any, on: boolean) {
    setAsking(null)
    setNotice(null)
    setSwitching((s) => new Set(s).add(row.id))
    const res = await fetch('/api/ads/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: row.id, on }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j) {
      setChanged((c) => ({ ...c, [row.id]: { ...c[row.id], ownStatus: j.status, status: j.effective } }))
      setNotice({ text: `${row.name}: ${on ? 'ligado' : 'desligado'} na Meta.`, undo: on ? undefined : row })
      notifyStatusChange()
    } else setNotice({ bad: true, text: `${row.name}: nada mudou. ${[j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ')}` })
    setSwitching((s) => { const next = new Set(s); next.delete(row.id); return next })
  }

  async function duplicate(row: any, budget: string, mode: 'paused' | 'tomorrow') {
    const cents = budget.trim() ? Math.round(Number(budget.replace(',', '.')) * 100) : null
    if (cents != null && !(cents > 0)) { setNotice({ bad: true, text: 'Orçamento inválido.' }); return }
    setCopying(null)
    setNotice({ text: `Duplicando ${row.name}...` })
    const res = await fetch('/api/ads/duplicate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: row.id, budgetCents: cents, mode }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j) setNotice({ text: `${row.name} duplicado${mode === 'tomorrow' ? ' e agendado para 00:00 de amanhã' : ' (pausado)'}.${j.budget === 'failed' ? ' A cópia foi criada, mas o orçamento não pôde ser alterado.' : ''} Aparece na tabela após a próxima sincronização.` })
    else setNotice({ bad: true, text: `${row.name}: não duplicou. ${[j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ')}` })
  }

  const parseCents = (text: string) => {
    const n = Number(text.trim().replace(/\./g, '').replace(',', '.'))
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0
  }

  function startEdit(row: any, kind: 'budget' | 'bid') {
    const from = kind === 'bid' ? Number(row.bidAmount) : Number(row.budget || row.dailyBudget || row.lifetimeBudget)
    setNotice(null)
    setEditing({ row, kind, from, text: decimal(from / 100, 2), saving: false, error: '' })
  }

  async function saveEdit() {
    if (!editing) return
    const to = parseCents(editing.text)
    if (!to) { setEditing({ ...editing, error: 'Informe um valor maior que zero.' }); return }
    if (to === editing.from) { setEditing(null); return }
    setEditing({ ...editing, saving: true, error: '' })
    const { row, kind } = editing
    const res = await fetch('/api/ads/amount', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: row.id, kind, value: to }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j) {
      const patch = kind === 'bid' ? { bidAmount: j.to } : { budget: j.to, ...(Number(row.lifetimeBudget) > 0 ? { lifetimeBudget: j.to } : { dailyBudget: j.to }) }
      setChanged((c) => ({ ...c, [row.id]: { ...c[row.id], ...patch } }))
      setEditing(null)
      setNotice({ text: `${row.name}: ${kind === 'bid' ? 'lance' : 'orçamento'} de ${money(j.from, row.accountCurrency || currency)} para ${money(j.to, row.accountCurrency || currency)} na Meta.` })
    } else setEditing({ ...editing, saving: false, error: [j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ') })
  }

  async function pauseSelected() {
    const ids = picked.map((r) => String(r.id)).slice(0, 50)
    setSwitching((s) => new Set([...s, ...ids]))
    setNotice(null)
    const res = await fetch('/api/ads/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ids, on: false }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    const results: { id: string; ok: boolean; status?: string; effective?: string; error?: string }[] = res?.ok && j?.results ? j.results : []
    setChanged((c) => ({ ...c, ...Object.fromEntries(results.filter((x) => x.ok).map((x) => [x.id, { ...c[x.id], ownStatus: x.status, status: x.effective }])) }))
    if (res?.ok && results.some((x) => x.ok)) notifyStatusChange()
    const failed = results.filter((x) => !x.ok)
    setNotice(res?.ok
      ? failed.length
        ? { bad: true, text: `${results.length - failed.length} de ${results.length} desligados. ${failed.length} não mudou: ${failed[0].error}` }
        : { text: `${results.length} ${results.length === 1 ? 'item desligado' : 'itens desligados'} na Meta.` }
      : { bad: true, text: `Nada mudou. ${[j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ')}` })
    setSwitching((s) => { const next = new Set(s); ids.forEach((id) => next.delete(id)); return next })
    setSelected(new Set())
    setPausing(false)
  }
  return { switching, asking, setAsking, copying, setCopying, notice, setNotice, pausing, setPausing, editing, setEditing, turn, duplicate, startEdit, saveEdit, pauseSelected, notifyStatusChange, parseCents }
}
