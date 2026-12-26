'use client'

import { useEffect, useMemo, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { Field, Loading, Modal, usePanel } from '../../components/ui/ui'
import { prepStatus, type CalendarItem } from '@/lib/offers/opportunity-calendar'

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const KIND: Record<string, [string, string]> = {
  data: ['Data', 'bg-brand/15 text-brand'],
  sazonal: ['Temporada', 'bg-good/15 text-good'],
  tendencia: ['Tendência', 'bg-warn/15 text-warn'],
  custom: ['Minha', 'bg-fg/10 text-fg'],
}
const STATE: Record<string, [string, string]> = {
  preparar: ['Preparar agora', 'text-warn'],
  acontecendo: ['Acontecendo', 'text-good'],
  futuro: ['', 'text-muted'],
  passou: ['Passou', 'text-muted'],
}
const br = (d: string) => d.split('-').reverse().slice(0, 2).join('/')
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

async function send(method: string, body: object) {
  const res = await fetch('/api/calendar', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente novamente.')
  return j
}

export default function CalendarPage() {
  const { dashboardId } = usePanel()
  const today = todayLocal()
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [items, setItems] = useState<CalendarItem[] | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<any>(null)
  const [hidePast, setHidePast] = useState(true)

  const load = () => {
    if (!dashboardId) return
    fetch(`/api/calendar?dashboardId=${dashboardId}&year=${year}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      setItems(j.items); setError('')
    }).catch((e) => setError(e.message))
  }
  useEffect(load, [dashboardId, year])

  const withState = useMemo(() => (items || []).map((it) => ({ ...it, ...prepStatus(it, today) })), [items, today])
  const now = withState.filter((it) => it.state === 'preparar' || it.state === 'acontecendo').sort((a, b) => a.daysTo - b.daysTo)

  if (!items) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading />

  const edit = (it?: any) => setForm(it ? { id: it.id, title: it.title, date: it.date, endDate: it.endDate || '', lead: String(it.lead), note: it.note || '' } : { title: '', date: today, endDate: '', lead: '15', note: '' })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button aria-label="Ano anterior" onClick={() => setYear(year - 1)} className="btn px-2.5"><Icon name="chevron" className="h-4 w-4 rotate-90" /></button>
          <span className="min-w-16 text-center text-lg font-semibold tabular-nums">{year}</span>
          <button aria-label="Próximo ano" onClick={() => setYear(year + 1)} className="btn px-2.5"><Icon name="chevron" className="h-4 w-4 -rotate-90" /></button>
          <label className="ml-2 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={hidePast} onChange={(e) => setHidePast(e.target.checked)} /> Ocultar o que passou</label>
        </div>
        <button onClick={() => edit()} className="btn btn-primary"><Icon name="plus" /> Nova data</button>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}

      {now.length > 0 && (
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">Hora de agir</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {now.map((it) => <Item key={it.id} it={it} onEdit={it.kind === 'custom' ? () => edit(it) : undefined} />)}
          </ul>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {MONTHS.map((name, i) => {
          const m = `${year}-${String(i + 1).padStart(2, '0')}`
          const list = withState.filter((it) => it.date.startsWith(m) && !(hidePast && it.state === 'passou'))
          return (
            <section key={m} className={`card space-y-3 p-4 ${today.startsWith(m) ? 'border-brand/60' : ''}`}>
              <h3 className="font-semibold">{name}</h3>
              {list.length ? <ul className="space-y-3">{list.map((it) => <Item key={it.id} it={it} onEdit={it.kind === 'custom' ? () => edit(it) : undefined} />)}</ul>
                : <p className="text-sm text-muted">Nada mapeado.</p>}
            </section>
          )
        })}
      </div>

      {form && <EventForm initial={form} dashboardId={dashboardId} onClose={() => setForm(null)} onSaved={() => { setForm(null); load() }} />}
    </div>
  )
}

function Item({ it, onEdit }: { it: any; onEdit?: () => void }) {
  const [kind, kindTone] = KIND[it.kind] || KIND.custom
  const [state, stateTone] = STATE[it.state]
  return (
    <li className={`space-y-1.5 rounded-lg border border-line/60 p-3 text-sm ${it.state === 'passou' ? 'opacity-60' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium leading-snug">{it.title}</span>
        {onEdit && <button aria-label="Editar" onClick={onEdit} className="shrink-0 text-muted hover:text-fg"><Icon name="edit" /></button>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`tag ${kindTone}`}>{kind}</span>
        <span className="tabular-nums text-muted">{br(it.date)}{it.endDate ? ` a ${br(it.endDate)}` : ''}</span>
        {state && <span className={`font-medium ${stateTone}`}>{state}</span>}
        {it.state === 'futuro' && it.lead > 0 && <span className="text-muted">preparar a partir de {br(it.prepStart)}</span>}
        {(it.state === 'preparar') && it.daysTo > 0 && <span className="text-muted">faltam {it.daysTo} dias</span>}
      </div>
      {it.ideas?.length > 0 && <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted">{it.ideas.map((idea: string) => <li key={idea}>{idea}</li>)}</ul>}
      {it.note && <p className="whitespace-pre-line text-xs text-muted">{it.note}</p>}
    </li>
  )
}

function EventForm({ initial, dashboardId, onClose, onSaved }: { initial: any; dashboardId: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: object) => setF({ ...f, ...patch })
  const payload = () => ({ dashboardId, id: f.id, title: f.title, date: f.date, endDate: f.endDate || null, lead: Number(f.lead || 0), note: f.note })

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await fn(); onSaved() } catch (err) { setError(errMessage(err)); setBusy(false) }
  }

  return (
    <Modal title={f.id ? 'Editar data' : 'Nova data de oportunidade'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => send(f.id ? 'PATCH' : 'POST', payload())) }} className="space-y-4">
        <Field label="Nome"><input value={f.title} onChange={(e) => set({ title: e.target.value })} className="field w-full" placeholder="Ex.: Copa do Mundo, lançamento de recurso no app" required /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Data / início"><input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} className="field w-full" required /></Field>
          <Field label="Fim (opcional)"><input type="date" value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} className="field w-full" /></Field>
          <Field label="Preparar com (dias)"><input inputMode="numeric" value={f.lead} onChange={(e) => set({ lead: e.target.value.replace(/\D/g, '') })} className="field w-full" /></Field>
        </div>
        <Field label="Ideias de oferta / anotações"><textarea value={f.note} onChange={(e) => set({ note: e.target.value })} rows={4} className="field w-full" placeholder="Produto, promessa, criativos..." /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-between gap-2">
          {f.id ? <button type="button" disabled={busy} onClick={() => run(() => send('DELETE', { dashboardId, id: f.id }))} className="btn text-bad">Excluir</button> : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn">Cancelar</button>
            <button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar'}</button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
