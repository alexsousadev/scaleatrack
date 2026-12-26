'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { Empty, Field, Loading, Modal, usePanel } from '../../components/ui/ui'
import { REF_KINDS } from '@/lib/offers/offer-refs'
import type { OfferRow } from './shared'

type Ref = { id: string; kind: string; url: string | null; body: string; tags: string[]; createdAt: string }
const kindOf = (k: string) => REF_KINDS[k as keyof typeof REF_KINDS] ?? k

async function send(method: string, body: object) {
  const res = await fetch('/api/offers/refs', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => ({}))
  if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente novamente.')
}

/** Swipe file: concorrentes, anuncios, hooks e ideias guardados na oferta. */
export default function Refs({ offer }: { offer: OfferRow }) {
  const { dashboardId } = usePanel()
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<{ id?: string; kind: string; url: string; body: string; tags: string } | null>(null)
  const [filter, setFilter] = useState('')

  const load = () => fetch(`/api/offers/refs?dashboardId=${dashboardId}&offerId=${offer.id}`).then(async (r) => {
    const j = await r.json()
    if (!r.ok) throw new Error(j.error)
    setRefs(j.refs); setError('')
  }).catch((e) => setError(e.message))
  useEffect(() => { if (dashboardId) void load() }, [dashboardId, offer.id])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setError('')
    try {
      await send(form.id ? 'PATCH' : 'POST', { dashboardId, offerId: offer.id, id: form.id, kind: form.kind, url: form.url, body: form.body, tags: form.tags })
      setForm(null); await load()
    } catch (err) { setError(errMessage(err)) }
  }

  if (!refs) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={2} />
  const tags = [...new Set(refs.flatMap((r) => r.tags))].sort()
  const shown = filter ? refs.filter((r) => r.kind === filter || r.tags.includes(filter)) : refs

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrar" className="field">
          <option value="">Todas</option>
          {Object.entries(REF_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          {tags.map((t) => <option key={t} value={t}>#{t}</option>)}
        </select>
        <button onClick={() => { setError(''); setForm({ kind: 'page', url: '', body: '', tags: '' }) }} className="btn btn-primary ml-auto"><Icon name="plus" /> Nova referência</button>
      </div>
      {error && !form && <p role="alert" className="text-sm text-bad">{error}</p>}

      {shown.length === 0 ? <Empty>Nenhuma referência ainda. Guarde páginas de concorrentes, anúncios, hooks e ideias.</Empty> : (
        <ul className="space-y-3">
          {shown.map((r) => (
            <li key={r.id} className="card space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="tag bg-panel-2 text-muted">{kindOf(r.kind)}</span>
                {r.tags.map((t) => <span key={t} className="tag bg-brand/15 text-brand">#{t}</span>)}
                <span className="ml-auto flex gap-2">
                  <button onClick={() => { setError(''); setForm({ id: r.id, kind: r.kind, url: r.url ?? '', body: r.body, tags: r.tags.join(', ') }) }} className="btn px-2.5" aria-label="Editar"><Icon name="edit" /></button>
                  <button onClick={() => send('DELETE', { dashboardId, id: r.id }).then(load).catch((e) => setError(e.message))} className="btn btn-danger px-2.5" aria-label="Excluir"><Icon name="close" /></button>
                </span>
              </div>
              {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 break-all text-sm text-brand hover:underline">{r.url}<Icon name="external" className="h-3.5 w-3.5 shrink-0" /></a>}
              {r.body && <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>}
            </li>
          ))}
        </ul>
      )}

      {form && (
        <Modal title={form.id ? 'Editar referência' : 'Nova referência'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-4">
            <Field label="Tipo">
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="field w-full">
                {Object.entries(REF_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </Field>
            <Field label="Link (opcional)"><input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" maxLength={2000} className="field w-full" /></Field>
            <Field label="Texto"><textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} rows={4} maxLength={4000} className="field h-auto w-full py-2" /></Field>
            <Field label="Tags" hint="Separadas por vírgula"><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className="field w-full" /></Field>
            {error && <p role="alert" className="text-sm text-bad">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForm(null)} className="btn">Cancelar</button>
              <button className="btn btn-primary">Salvar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
