'use client'

import { useEffect, useRef, useState } from 'react'
import { usePanel } from '../../components/ui/ui'
import { ACTIONS, type Action, type Level } from '@/lib/rules/rule-config'

type Run = { id: number; object_name: string; action: Action; result: string; detail: string; created_at: string; rule_name: string | null; rule_removed: number; level: Level | null; account: string | null; campaign: string | null; adset: string | null; offer: string | null }

const RESULTS: Record<string, [string, string]> = { done: ['Feito', 'bg-good/15 text-good'], simulated: ['Simulado', 'bg-brand/15 text-brand'], skipped: ['Sem mexer', 'bg-panel-2 text-muted'], failed: ['Falhou', 'bg-bad/15 text-bad'] }
const FILTERS: [string, string][] = [['', 'Tudo'], ['done', 'Feito na Meta'], ['simulated', 'Simulado'], ['skipped', 'Sem mexer'], ['failed', 'Falhou']]
const ONE: Record<Level, string> = { campaign: 'Campanha', adset: 'Conjunto', ad: 'Anúncio' }
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })

/** Sem `ruleId`, junta todas as regras da operacao. */
export default function History({ ruleId, empty }: { ruleId?: string; empty: string }) {
  const { dashboardId } = usePanel()
  const [result, setResult] = useState('')
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const turn = useRef(0)

  async function load(before = 0) {
    const mine = ++turn.current
    setBusy(true)
    const res = await fetch(`/api/rules/runs?dashboardId=${dashboardId}${ruleId ? `&id=${ruleId}` : ''}${result ? `&result=${result}` : ''}${before ? `&before=${before}` : ''}`).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (mine !== turn.current) return
    setBusy(false)
    if (!res?.ok) return setError('Não foi possível carregar o histórico. Tente novamente.')
    setError('')
    setRuns((old) => (before && old ? [...old, ...j.runs] : j.runs))
    setMore(j.more)
  }
  useEffect(() => { if (dashboardId) { setRuns(null); void load() } }, [dashboardId, ruleId, result])

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filtrar histórico" className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {FILTERS.map(([v, t]) => <button key={v} type="button" aria-pressed={result === v} onClick={() => setResult(v)} className="chip">{t}</button>)}
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {!runs ? !error && <p role="status" className="text-sm text-muted">Carregando...</p> : !runs.length ? <p className="py-6 text-center text-sm text-muted">{result ? 'Nada com este filtro.' : empty}</p> : (
        <ul className="text-sm">
          {runs.map((r, i) => {
            const path = [r.campaign && `Campanha ${r.campaign}`, r.adset && `Conjunto ${r.adset}`].filter(Boolean).join(' › ')
            return (
              <li key={r.id}>
                {(!i || day(runs[i - 1].created_at) !== day(r.created_at)) && <h3 className={`border-b border-line/60 pb-2 text-xs text-muted first-letter:uppercase ${i ? 'pt-5' : ''}`}>{day(r.created_at)}</h3>}
                <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] gap-x-3 border-b border-line/60 py-3">
                  <time dateTime={r.created_at} className="tabular-nums text-muted">{new Date(r.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time>
                  <div className="min-w-0 space-y-0.5">
                    <p className="break-words"><span className="text-muted">{ACTIONS[r.action]?.replace(' (bid cap)', '')} {r.level ? ONE[r.level].toLowerCase() : ''}</span> <b className="font-medium">{r.object_name}</b></p>
                    {path && <p className="break-words text-xs text-muted">{path}</p>}
                    <p className="break-words text-xs text-muted">{[r.account && `Conta ${r.account}`, r.offer].filter(Boolean).join(' · ') || 'Não está mais na Meta'}</p>
                    <p className={`break-words text-xs ${r.result === 'failed' ? 'text-bad' : ''}`}>{r.detail}</p>
                    {!ruleId && <p className="break-words text-xs text-muted">Regra: {r.rule_name || 'sem nome'}{Number(r.rule_removed) ? ' (excluída)' : ''}</p>}
                  </div>
                  <span className={`tag h-fit ${RESULTS[r.result]?.[1] ?? ''}`}>{RESULTS[r.result]?.[0] ?? r.result}</span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {more && runs && <button type="button" disabled={busy} onClick={() => void load(runs[runs.length - 1].id)} className="btn w-full">{busy ? 'Carregando...' : 'Mostrar mais'}</button>}
    </div>
  )
}
