'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loading, usePanel } from '../../components/ui/ui'

type Note = { id: string; date: string; text: string }

/** Diario de bordo: mudancas fora da Meta (VSL, preco, checkout) para cruzar com os numeros. */
export default function OfferNotes({ offerId }: { offerId: string }) {
  const { dashboardId } = usePanel()
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [text, setText] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/offers/notes?dashboardId=${dashboardId}&offerId=${offerId}`).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok) setNotes(j.notes)
  }, [dashboardId, offerId])
  useEffect(() => { void load() }, [load])

  async function send(method: 'POST' | 'DELETE', body: object) {
    const res = await fetch('/api/offers/notes', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (!res?.ok) return setError(j?.error || 'Não foi possível salvar. Tente novamente.')
    setError('')
    if (method === 'POST') setText('')
    await load()
  }

  return (
    <section className="card space-y-3 p-4 md:p-5">
      <div>
        <h3 className="font-semibold">Diário de bordo</h3>
        <p className="text-sm text-muted">Anote o que mudou fora da Meta (VSL, preço, checkout). A IA usa isso na análise.</p>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void send('POST', { offerId, date, text }) }}>
        <input type="date" aria-label="Data" value={date} onChange={(e) => setDate(e.target.value)} className="field w-40" />
        <input aria-label="Anotação" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Ex.: troquei a VSL por uma versão de 8 min" className="field min-w-0 flex-1 basis-64" />
        <button type="submit" className="btn btn-primary" disabled={!text.trim()}>Anotar</button>
      </form>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {!notes ? <Loading rows={1} /> : notes.length === 0 ? <p className="text-sm text-muted">Nenhuma anotação ainda.</p> : (
        <ul className="divide-y divide-line/60 text-sm">
          {notes.map((n) => (
            <li key={n.id} className="flex items-start gap-3 py-2">
              <time dateTime={n.date} className="w-24 shrink-0 tabular-nums text-muted">{n.date.split('-').reverse().join('/')}</time>
              <span className="min-w-0 flex-1 break-words">{n.text}</span>
              <button type="button" aria-label="Excluir anotação" onClick={() => { void send('DELETE', { id: n.id }) }} className="text-xs text-muted hover:text-bad">Excluir</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
