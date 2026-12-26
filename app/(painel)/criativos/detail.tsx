'use client'

import { useEffect, useState } from 'react'
import { Loading, money, num, ratio, useQuery } from '../../components/ui/ui'

type Day = { date: string; spend: number; revenue: number; cost: number; sales: number }
const short = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`
const sum = (days: Day[]) => {
  const t = days.reduce((a, d) => ({ spend: a.spend + d.spend, revenue: a.revenue + d.revenue, cost: a.cost + d.cost, sales: a.sales + d.sales }), { spend: 0, revenue: 0, cost: 0, sales: 0 })
  return { ...t, profit: t.revenue - t.cost - t.spend }
}

/** Lucro por dia, alteracoes feitas na Meta e a media de antes e depois delas. */
export default function Detail({ ads, currency, body, title }: { ads: string[]; currency: string; body?: string | null; title?: string | null }) {
  const query = useQuery()
  const [data, setData] = useState<{ days: Day[]; changes: any[]; changesFailed: boolean } | null>(null)
  const [error, setError] = useState(false)
  const [picked, setPicked] = useState('')
  const ids = ads.join(',')
  useEffect(() => {
    let live = true
    setData(null); setError(false); setPicked('')
    fetch(`/api/creatives/detail?${query}&ads=${ids}`).then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then((j) => { if (live) setData(j) }).catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [query, ids])

  if (error) return <p role="alert" className="text-sm text-bad">Não foi possível carregar a evolução. Feche e abra o criativo de novo.</p>
  if (!data) return <Loading rows={2} />
  const { days, changes } = data
  const profit = days.map((d) => d.revenue - d.cost - d.spend)
  const up = Math.max(0, ...profit), down = Math.max(0, ...profit.map((v) => -v)), total = up + down
  const dates = [...new Set(changes.map((c) => c.date))]
  const date = picked || dates[0]
  // O dia da alteracao mistura os dois lados, entao fica fora da conta.
  const sides = date ? [['Antes', days.filter((d) => d.date < date && d.spend + d.revenue > 0)], ['Depois', days.filter((d) => d.date > date && d.spend + d.revenue > 0)]] as const : null

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0">
        <h4 className="text-sm font-semibold">Lucro por dia</h4>
        {!total ? <p className="py-10 text-center text-sm text-muted">Sem gasto ou venda nesses dias.</p> : (
          <ul className="mt-3 flex h-40 gap-px sm:gap-1">
            {days.map((d, i) => {
              const v = profit[i]
              const changed = dates.includes(d.date)
              const text = `${short(d.date)}: lucro ${money(v, currency)}, gasto ${money(d.spend, currency)}, ${num(d.sales)} ${d.sales === 1 ? 'venda' : 'vendas'}${changed ? ', teve alteração' : ''}`
              return (
                <li key={d.date} title={text} className="flex min-w-0 flex-1 flex-col hover:bg-panel-2">
                  <span className="sr-only">{text}</span>
                  <span className="h-4 text-center text-xs leading-4 text-warn" aria-hidden="true">{changed ? '◆' : ''}</span>
                  <span className="flex flex-1 flex-col">
                    <span className="flex items-end border-b border-muted/50" style={{ height: `${(up / total) * 100}%` }}><span className="w-full rounded-t-sm bg-good" style={{ height: v > 0 ? `max(2px, ${(v / up) * 100}%)` : 0 }} /></span>
                    <span className="flex-1"><span className="block w-full rounded-b-sm bg-bad" style={{ height: v < 0 ? `max(2px, ${(-v / down) * 100}%)` : 0 }} /></span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        <div className="mt-2 flex justify-between text-xs text-muted"><span>{short(days[0].date)}</span><span>◆ teve alteração</span><span>{short(days[days.length - 1].date)}</span></div>
        {(title || body) && <details data-ad-text className="mt-4 text-sm"><summary className="cursor-pointer text-muted hover:text-fg">Texto do anúncio</summary>{title && <p className="mt-2 font-medium">{title}</p>}{body && <p className="mt-1 max-w-prose whitespace-pre-line text-muted">{body}</p>}</details>}
      </div>

      <div className="min-w-0 text-sm">
        <h4 className="font-semibold">Alterações na Meta</h4>
        {data.changesFailed && <p className="mt-2 text-warn">A Meta não liberou o histórico agora. Tente de novo em alguns minutos.</p>}
        {!changes.length ? !data.changesFailed && <p className="mt-2 text-muted">Nenhuma alteração no anúncio, conjunto ou campanha nesses dias.</p> : <>
          {dates.length > 1 && <label className="mt-2 flex items-center gap-2 text-muted">Comparar pela alteração de<select value={date} onChange={(e) => setPicked(e.target.value)} className="field">{dates.map((d) => <option key={d} value={d}>{short(d)}</option>)}</select></label>}
          {sides && (
            <table className="mt-3 w-full tabular-nums">
              <thead className="text-left text-xs text-muted"><tr><th className="pb-1 font-normal">Média por dia</th><th className="pb-1 text-right font-normal">Lucro</th><th className="pb-1 text-right font-normal">ROAS</th><th className="pb-1 text-right font-normal">CPA</th></tr></thead>
              <tbody>{sides.map(([name, list]) => {
                const t = sum([...list])
                return <tr key={name} className="border-t border-line/60"><td className="py-2">{name} <span className="text-xs text-muted">{num(list.length)} {list.length === 1 ? 'dia' : 'dias'}</span></td>
                  <td className={`text-right font-semibold ${!list.length ? '' : t.profit >= 0 ? 'text-good' : 'text-bad'}`}>{list.length ? money(Math.round(t.profit / list.length), currency) : '—'}</td>
                  <td className="text-right">{t.spend ? `${ratio(t.revenue / t.spend)}x` : '—'}</td><td className="text-right">{t.sales && t.spend ? money(Math.round(t.spend / t.sales), currency) : '—'}</td></tr>
              })}</tbody>
            </table>
          )}
          <ul className="mt-3 max-h-48 divide-y divide-line/60 overflow-y-auto">
            {changes.map((c, i) => (
              <li key={i} className="py-2"><span className="flex gap-3"><span className="min-w-0 flex-1">{c.what}</span><span className="text-xs tabular-nums text-muted">{new Date(c.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></span>
                <span className="block truncate text-xs text-muted" title={c.object}>{c.from && c.to ? `${c.from} → ${c.to} · ` : ''}{c.object}</span></li>
            ))}
          </ul>
        </>}
      </div>
    </div>
  )
}
