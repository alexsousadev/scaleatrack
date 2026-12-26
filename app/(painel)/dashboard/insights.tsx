'use client'

import { useEffect, useState } from 'react'
import Icon from '../../components/ui/icons'
import { Field, Modal, decimal, money, pct, usePanel, useQuery } from '../../components/ui/ui'

/** "+18% vs ontem". neutral: subir nao e bom nem ruim (ex.: gasto). */
export function Delta({ value, label, neutral }: { value: number | null | undefined; label: string; neutral?: boolean }) {
  if (value == null) return <span className="text-muted">sem base {label}</span>
  const up = value >= 0
  const tone = neutral || Math.abs(value) < 0.005 ? 'text-muted' : up ? 'text-good' : 'text-bad'
  return <span className={tone}>{up ? '+' : '−'}{decimal(Math.abs(value) * 100, 0)}% {label}</span>
}

export const deltaLabel = (from: string, to: string, today: string) => {
  if (from !== to) return 'vs período anterior'
  return from === today ? 'vs ontem' : 'vs dia anterior'
}

const toCents = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100)
const fromCents = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') : '')

function Bar({ value, tone = 'bg-brand' }: { value: number; tone?: string }) {
  return <div className="h-2 overflow-hidden rounded-full bg-ink" aria-hidden="true"><div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} /></div>
}

/** Meta de lucro diária e mensal, com projeção de fechamento quando o período é hoje. */
export function GoalPanel({ data, currency, reload }: { data: any; currency: string; reload: () => void }) {
  const { dashboardId } = usePanel()
  const [editing, setEditing] = useState(false)
  const g = data.goal || { dailyCents: 0, monthlyCents: 0, days: 1, monthProfit: 0 }
  const proj = data.projection
  const dailyTarget = g.dailyCents * g.days
  const hasGoal = g.dailyCents > 0 || g.monthlyCents > 0

  return (
    <section className="card space-y-4 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold"><Icon name="target" className="h-[18px] w-[18px] text-brand" /> Metas e projeção</h2>
        <button onClick={() => setEditing(true)} className="btn h-9 text-sm"><Icon name="edit" /> {hasGoal ? 'Editar metas' : 'Definir metas'}</button>
      </div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {g.dailyCents > 0 && (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between text-sm"><span className="text-muted">Meta diária{g.days > 1 ? ` (${g.days} dias)` : ''}</span><span className="tabular-nums"><b>{money(data.profit, currency)}</b> de {money(dailyTarget, currency)}</span></div>
            <Bar value={data.profit / dailyTarget} tone={data.profit >= dailyTarget ? 'bg-good' : 'bg-brand'} />
            <div className="text-xs text-muted">{pct(Math.max(0, data.profit / dailyTarget), 0)} da meta</div>
          </div>
        )}
        {g.monthlyCents > 0 && (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between text-sm"><span className="text-muted">Meta do mês</span><span className="tabular-nums"><b>{money(g.monthProfit, currency)}</b> de {money(g.monthlyCents, currency)}</span></div>
            <Bar value={g.monthProfit / g.monthlyCents} tone={g.monthProfit >= g.monthlyCents ? 'bg-good' : 'bg-brand'} />
            <div className="text-xs text-muted">{pct(Math.max(0, g.monthProfit / g.monthlyCents), 0)} da meta</div>
          </div>
        )}
        {proj && (
          <div className="space-y-1 text-sm">
            <div className="text-muted">Fechamento projetado do dia</div>
            <div className={`text-xl font-semibold tabular-nums ${proj.profit >= 0 ? 'text-good' : 'text-bad'}`}>{money(proj.profit, currency)} <span className="text-sm font-normal text-muted">de lucro</span></div>
            <div className="text-xs text-muted">Faturamento {money(proj.revenue, currency)} · gasto {money(proj.spend, currency)} · {proj.method === 'historico' ? 'pelo ritmo por hora dos últimos 14 dias' : 'em ritmo linear, ainda sem histórico'}</div>
            {g.dailyCents > 0 && <div className="text-xs text-muted">{proj.profit >= g.dailyCents ? 'Deve bater a meta diária.' : `Faltam ${money(g.dailyCents - proj.profit, currency)} para a meta diária nesse ritmo.`}</div>}
          </div>
        )}
        {!hasGoal && !proj && <p className="text-sm text-muted">Defina uma meta de lucro diária ou mensal para acompanhar o progresso aqui.</p>}
      </div>
      {editing && <GoalForm initial={g} dashboardId={dashboardId} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload() }} />}
    </section>
  )
}

function GoalForm({ initial, dashboardId, onClose, onSaved }: { initial: any; dashboardId: string; onClose: () => void; onSaved: () => void }) {
  const [daily, setDaily] = useState(fromCents(initial.dailyCents))
  const [monthly, setMonthly] = useState(fromCents(initial.monthlyCents))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const dailyCents = daily ? toCents(daily) : 0, monthlyCents = monthly ? toCents(monthly) : 0
    if (![dailyCents, monthlyCents].every((v) => Number.isFinite(v) && v >= 0)) { setError('Informe valores válidos.'); return }
    setBusy(true); setError('')
    const res = await fetch('/api/goals', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, dailyCents, monthlyCents }) }).catch(() => null)
    if (!res?.ok) { setError((await res?.json().catch(() => null))?.error || 'Não foi possível salvar.'); setBusy(false); return }
    onSaved()
  }
  return (
    <Modal title="Metas de lucro" description="Vazio ou zero desliga a meta." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Meta diária de lucro"><input inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} placeholder="0,00" className="field w-full" /></Field>
        <Field label="Meta mensal de lucro"><input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="0,00" className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar'}</button></div>
      </form>
    </Modal>
  )
}

const DAYS = [['Seg', 1], ['Ter', 2], ['Qua', 3], ['Qui', 4], ['Sex', 5], ['Sáb', 6], ['Dom', 0]] as const

/** Lucro por dia da semana x hora. Verde lucra, vermelho perde; a cor segue o maior valor absoluto. */
export function Heatmap({ accounts, currency }: { accounts?: string; currency: string }) {
  const query = useQuery()
  const [cells, setCells] = useState<any[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!query) return
    let active = true
    fetch(`/api/metrics/heatmap?${query}${accounts ? `&accounts=${encodeURIComponent(accounts)}` : ''}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      if (active) { setCells(j.cells); setError('') }
    }).catch((e) => active && setError(e.message || 'Não foi possível carregar o mapa.'))
    return () => { active = false }
  }, [query, accounts])

  const map = new Map((cells || []).map((c) => [`${c.dow}:${c.hour}`, c]))
  const max = Math.max(1, ...(cells || []).map((c) => Math.abs(c.profit)))
  return (
    <section className="card p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">Lucro por dia da semana e hora<span className="ml-2 font-normal text-muted">Vendas líquidas menos o gasto de cada hora</span></h2>
      </div>
      {error ? <p role="alert" className="text-sm text-bad">{error}</p> : !cells ? <p className="py-6 text-center text-sm text-muted">Carregando...</p> : cells.length === 0 ? <p className="py-6 text-center text-sm text-muted">Nenhuma venda ou gasto por hora no período.</p> : (
        <div className="overflow-x-auto">
          <div className="grid min-w-[44rem] gap-0.5 text-[10px] text-muted" style={{ gridTemplateColumns: 'auto repeat(24, minmax(0, 1fr))' }}>
            <span />
            {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center tabular-nums">{h}</span>)}
            {DAYS.map(([name, dow]) => (
              <div key={name} className="contents">
                <span className="pr-2 text-right text-xs leading-7">{name}</span>
                {Array.from({ length: 24 }, (_, h) => {
                  const c = map.get(`${dow}:${h}`)
                  const a = c ? Math.max(0.12, Math.min(1, Math.abs(c.profit) / max)) : 0
                  const bg = c && c.profit !== 0 ? `color-mix(in srgb, var(${c.profit > 0 ? '--good' : '--bad'}) ${Math.round(a * 100)}%, transparent)` : undefined
                  return <span key={h} tabIndex={c ? 0 : undefined} className="h-7 rounded-sm bg-ink" style={bg ? { background: bg } : undefined}
                    title={c ? `${name} ${h}h: lucro ${money(c.profit, currency)} · ${c.sales} vendas · receita ${money(c.revenue, currency)} · gasto ${money(c.spend, currency)}` : `${name} ${h}h: sem dados`} />
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
