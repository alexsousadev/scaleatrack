'use client'

import { useEffect, useState } from 'react'
import { Empty, Loading, money, usePanel } from '../../components/ui/ui'
import type { Suggestion } from '@/lib/ai-suggestions'

const KINDS = { pause: 'Pausar', activate: 'Ativar', budget: 'Orçamento', draft: 'Rascunho' } as const
const STATUS = { pending: 'Pendente', approved: 'Aprovada', rejected: 'Rejeitada', failed: 'Falhou' } as const
const TONE = { pending: 'bg-warn/15 text-warn', approved: 'bg-good/15 text-good', rejected: 'bg-panel-2 text-muted', failed: 'bg-bad/15 text-bad' } as const

export default function SuggestionsPage() {
  const { dashboardId, currency } = usePanel()
  const [list, setList] = useState<Suggestion[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  const load = () => {
    if (!dashboardId) return
    fetch(`/api/suggestions?dashboardId=${dashboardId}`).then(async (r) => { if (!r.ok) throw new Error(); setList((await r.json()).suggestions) }).catch(() => setError('Não foi possível carregar as sugestões.'))
  }
  useEffect(load, [dashboardId])

  async function decide(id: string, decision: 'approve' | 'reject') {
    setBusy(id); setError('')
    const res = await fetch('/api/suggestions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id, decision }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy('')
    if (!res?.ok) setError(j?.error || 'Não foi possível decidir. Tente novamente.')
    else if (j?.error) setError(`A Meta recusou: ${j.error}`)
    load()
  }

  if (!list) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading />
  const describe = (s: Suggestion) => s.kind === 'budget'
    ? `${s.payload.name}: orçamento diário de ${money(s.payload.fromCents ?? 0, currency)} para ${money(s.payload.valueCents ?? 0, currency)}`
    : `${s.payload.name ?? s.objectId}`

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">A IA conectada só sugere. Nada muda na Meta até você aprovar. Aumentos de orçamento respeitam o teto diário.</p>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {list.length === 0 ? <Empty>Nenhuma sugestão ainda. Quando a IA sugerir pausar, ajustar orçamento ou criar um rascunho, aparece aqui.</Empty> : (
        <ul className="card divide-y divide-line/60">
          {list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="tag bg-panel-2 text-muted">{KINDS[s.kind]}</span><span className="break-words font-medium">{describe(s)}</span><span className={`tag ${TONE[s.status]}`}>{STATUS[s.status]}</span></div>
                <div className="mt-1 text-muted">{s.reason}</div>
                {s.payload.error && <div className="mt-1 text-xs text-bad">{String(s.payload.error)}</div>}
                <div className="mt-1 text-xs text-muted">{new Date(s.createdAt).toLocaleString('pt-BR')}</div>
              </div>
              {s.status === 'pending' && (
                <div className="flex gap-2">
                  <button type="button" disabled={busy === s.id} onClick={() => void decide(s.id, 'reject')} className="btn">Rejeitar</button>
                  <button type="button" disabled={busy === s.id} onClick={() => void decide(s.id, 'approve')} className="btn btn-primary">{busy === s.id ? 'Aplicando...' : 'Aprovar'}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
