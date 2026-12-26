'use client'

import { useEffect, useState } from 'react'
import { Loading, money, num, usePanel } from '../../components/ui/ui'

type Running = { campaignId: string; name: string; account: string; currency: string; offer: string; cents: number; brlCents: number | null }
type Scheduled = { id: string; name: string; startAt: string; account: string; currency: string; offer: string; cents: number; brlCents: number | null }
type Data = { running: Running[]; scheduled: Scheduled[] }
/** Soma em real; o que veio em outra moeda fica guardado para mostrar entre parenteses. */
type Sum = { brl: number; foreign: Record<string, number>; missing: boolean }
const empty = (): Sum => ({ brl: 0, foreign: {}, missing: false })
const add = (sum: Sum, x: { currency: string; cents: number; brlCents: number | null }) => {
  if (x.currency === 'BRL') sum.brl += x.cents
  else {
    sum.foreign[x.currency] = (sum.foreign[x.currency] ?? 0) + x.cents
    if (x.brlCents == null) sum.missing = true
    else sum.brl += x.brlCents
  }
}
const both = (a: Sum, b: Sum): Sum => {
  const out: Sum = { brl: a.brl + b.brl, foreign: { ...a.foreign }, missing: a.missing || b.missing }
  for (const [c, v] of Object.entries(b.foreign)) out.foreign[c] = (out.foreign[c] ?? 0) + v
  return out
}
const extra = (sum: Sum) => Object.entries(sum.foreign).filter(([, v]) => v > 0).map(([c, v]) => money(v, c)).join(' + ')
function Value({ sum, className = '' }: { sum: Sum; className?: string }) {
  const note = extra(sum)
  return <span className={className}>{money(sum.brl)}{sum.missing && <span title="Sem cotação de hoje para parte do valor"> *</span>}{note && <span className="ml-1 text-xs font-normal text-muted">({note})</span>}</span>
}
const one = (x: { currency: string; cents: number; brlCents: number | null }) => x.currency === 'BRL' ? money(x.cents) : <>{x.brlCents == null ? '-' : money(x.brlCents)} <span className="text-muted">({money(x.cents, x.currency)})</span></>
const when = (startAt: string) => new Date(`${startAt}:00Z`).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })

export default function BudgetPage() {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    if (!dashboardId) return
    setData(null)
    fetch(`/api/budget?dashboardId=${dashboardId}`).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setData(j) })
      .catch((e) => setError(e?.message || 'Não foi possível carregar o orçamento.'))
  }, [dashboardId])

  if (error) return <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={4} />

  const offers = new Map<string, { running: Running[]; scheduled: Scheduled[]; now: Sum; later: Sum }>()
  const entry = (name: string) => offers.get(name) ?? offers.set(name, { running: [], scheduled: [], now: empty(), later: empty() }).get(name)!
  const totalNow = empty()
  const totalLater = empty()
  for (const r of data.running) { const e = entry(r.offer); e.running.push(r); add(e.now, r); add(totalNow, r) }
  for (const s of data.scheduled) { const e = entry(s.offer); e.scheduled.push(s); add(e.later, s); add(totalLater, s) }
  // "Sem oferta identificada" vai por ultimo; o resto do maior orcamento para o menor.
  const rows = [...offers.entries()].sort((a, b) => Number(a[0] === 'Sem oferta identificada') - Number(b[0] === 'Sem oferta identificada') || both(b[1].now, b[1].later).brl - both(a[1].now, a[1].later).brl)

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Rodando agora, por dia" sum={totalNow} hint={`${num(data.running.length)} ${data.running.length === 1 ? 'campanha ativa' : 'campanhas ativas'}`} />
        <Stat label="Programado, por dia" sum={totalLater} hint={`${num(data.scheduled.length)} ${data.scheduled.length === 1 ? 'campanha programada' : 'campanhas programadas'}`} />
        <Stat label="Total quando tudo estiver no ar" sum={both(totalNow, totalLater)} hint="Soma do orçamento diário das duas" strong />
      </div>

      {rows.length === 0 ? <div className="card px-6 py-12 text-center text-sm text-muted">Nenhuma campanha ativa ou programada com orçamento diário.</div> : (
        <section className="card overflow-hidden">
          <div className="hidden grid-cols-[1fr_10rem_10rem_10rem] gap-3 border-b border-line px-5 py-2 text-xs text-muted md:grid">
            <span>Oferta</span><span className="text-right">Rodando/dia</span><span className="text-right">Programado/dia</span><span className="text-right">Total/dia</span>
          </div>
          <ul className="divide-y divide-line/60 text-sm">
            {rows.map(([name, e]) => (
              <li key={name}>
                <button type="button" onClick={() => setOpen(open === name ? null : name)} aria-expanded={open === name}
                        className="grid w-full grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-panel-2/50 md:grid-cols-[1fr_10rem_10rem_10rem] md:px-5">
                  <span className="col-span-2 min-w-0 md:col-span-1">
                    <span className="block truncate font-medium" title={name}>{name}</span>
                    <span className="block text-xs text-muted">{num(e.running.length)} ativas · {num(e.scheduled.length)} programadas</span>
                    {name === 'Sem oferta identificada' && <span className="block text-xs text-warn">Ligue estas campanhas a uma oferta em Campanhas → Vincular campanhas</span>}
                  </span>
                  <span className="tabular-nums md:text-right"><span className="text-xs text-muted md:hidden">Rodando </span><Value sum={e.now} /></span>
                  <span className="tabular-nums text-brand md:text-right"><span className="text-xs text-muted md:hidden">Programado </span><Value sum={e.later} /></span>
                  <span className="col-span-2 font-semibold tabular-nums md:col-span-1 md:text-right"><span className="text-xs font-normal text-muted md:hidden">Total </span><Value sum={both(e.now, e.later)} /></span>
                </button>
                {open === name && (
                  <ul className="space-y-1.5 bg-ink/40 px-4 py-3 text-xs md:px-5">
                    {e.running.map((r) => (
                      <li key={r.campaignId} className="flex flex-wrap items-center gap-2">
                        <span className="tag bg-good/15 text-good">Ativa</span>
                        <span className="mr-auto min-w-0 truncate" title={r.name}>{r.name}</span>
                        <span className="text-muted">{r.account}</span>
                        <span className="tabular-nums">{one(r)}/dia</span>
                      </li>
                    ))}
                    {e.scheduled.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-2">
                        <span className="tag bg-brand/15 text-brand">{when(s.startAt)}</span>
                        <span className="mr-auto min-w-0 truncate" title={s.name}>{s.name}</span>
                        <span className="text-muted">{s.account}</span>
                        <span className="tabular-nums">+{one(s)}/dia</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Stat({ label, sum, hint, strong }: { label: string; sum: Sum; hint: string; strong?: boolean }) {
  return (
    <div className={`card p-4 ${strong ? 'border-brand/50' : ''}`}>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums"><Value sum={sum} /></p>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
    </div>
  )
}
