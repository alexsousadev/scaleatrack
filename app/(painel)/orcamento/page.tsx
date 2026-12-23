'use client'

import { useEffect, useState } from 'react'
import { Loading, money, num, usePanel } from '../../components/ui'

type Running = { campaignId: string; name: string; account: string; currency: string; offer: string; cents: number }
type Scheduled = { id: string; name: string; startAt: string; account: string; currency: string; offer: string; cents: number }
type Data = { running: Running[]; scheduled: Scheduled[] }
type Sum = Record<string, number>

const add = (sum: Sum, currency: string, cents: number) => { sum[currency] = (sum[currency] ?? 0) + cents }
/** Contas em moedas diferentes nao se somam: mostra "R$ 50 + MX$ 200". */
const fmt = (sum: Sum) => Object.entries(sum).filter(([, v]) => v > 0).map(([c, v]) => money(v, c)).join(' + ') || money(0)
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
  const entry = (name: string) => offers.get(name) ?? offers.set(name, { running: [], scheduled: [], now: {}, later: {} }).get(name)!
  const totalNow: Sum = {}
  const totalLater: Sum = {}
  for (const r of data.running) { const e = entry(r.offer); e.running.push(r); add(e.now, r.currency, r.cents); add(totalNow, r.currency, r.cents) }
  for (const s of data.scheduled) { const e = entry(s.offer); e.scheduled.push(s); add(e.later, s.currency, s.cents); add(totalLater, s.currency, s.cents) }
  const both = (a: Sum, b: Sum) => { const out: Sum = { ...a }; for (const [c, v] of Object.entries(b)) add(out, c, v); return out }
  const rows = [...offers.entries()].sort((a, b) => Object.values(both(b[1].now, b[1].later)).reduce((x, y) => x + y, 0) - Object.values(both(a[1].now, a[1].later)).reduce((x, y) => x + y, 0))

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Rodando agora, por dia" value={fmt(totalNow)} hint={`${num(data.running.length)} ${data.running.length === 1 ? 'campanha ativa' : 'campanhas ativas'}`} />
        <Stat label="Programado, por dia" value={fmt(totalLater)} hint={`${num(data.scheduled.length)} ${data.scheduled.length === 1 ? 'campanha programada' : 'campanhas programadas'}`} />
        <Stat label="Total quando tudo estiver no ar" value={fmt(both(totalNow, totalLater))} hint="Soma do orçamento diário das duas" strong />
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
                  </span>
                  <span className="tabular-nums md:text-right"><span className="text-xs text-muted md:hidden">Rodando </span>{fmt(e.now)}</span>
                  <span className="tabular-nums text-brand md:text-right"><span className="text-xs text-muted md:hidden">Programado </span>{fmt(e.later)}</span>
                  <span className="col-span-2 font-semibold tabular-nums md:col-span-1 md:text-right"><span className="text-xs font-normal text-muted md:hidden">Total </span>{fmt(both(e.now, e.later))}</span>
                </button>
                {open === name && (
                  <ul className="space-y-1.5 bg-ink/40 px-4 py-3 text-xs md:px-5">
                    {e.running.map((r) => (
                      <li key={r.campaignId} className="flex flex-wrap items-center gap-2">
                        <span className="tag bg-good/15 text-good">Ativa</span>
                        <span className="mr-auto min-w-0 truncate" title={r.name}>{r.name}</span>
                        <span className="text-muted">{r.account}</span>
                        <span className="tabular-nums">{money(r.cents, r.currency)}/dia</span>
                      </li>
                    ))}
                    {e.scheduled.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-2">
                        <span className="tag bg-brand/15 text-brand">{when(s.startAt)}</span>
                        <span className="mr-auto min-w-0 truncate" title={s.name}>{s.name}</span>
                        <span className="text-muted">{s.account}</span>
                        <span className="tabular-nums">+{money(s.cents, s.currency)}/dia</span>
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

function Stat({ label, value, hint, strong }: { label: string; value: string; hint: string; strong?: boolean }) {
  return (
    <div className={`card p-4 ${strong ? 'border-brand/50' : ''}`}>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
    </div>
  )
}
