'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { cachedJson } from '../../components/ui/cached-json'
import { Modal, money, num, ratio, usePanel } from '../../components/ui/ui'
import type { LiveAccount } from '@/lib/offers/offers'
import type { Account } from './balances'

type Row = { id: string; spend: number; approvedOrders: number; pendingOrders: number; refusedOrders?: number; revenue: number; profit: number }
const day = (d: string) => d.split('-').reverse().slice(0, 2).join('/')

/** O que esta no ar em uma conta, oferta por oferta, com o resultado no periodo do painel. */
export default function AccountDetail({ account: a, live, currency, onClose }: { account: Account; live: LiveAccount; currency: string; onClose: () => void }) {
  const { dashboardId, from, to } = usePanel()
  const [rows, setRows] = useState<Map<string, Row> | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    cachedJson(`/api/metrics/adobjects?dashboardId=${dashboardId}&level=campaign&accounts=${a.accountId}&from=${from}&to=${to}`, (j) => { setRows(new Map(j.results.map((r: Row) => [r.id, r]))); setError(false) }).catch(() => setError(true))
  }, [dashboardId, a.accountId, from, to])

  const sum = (ids: string[]) => ids.reduce((t, id) => {
    const r = rows?.get(id)
    return r ? { spend: t.spend + r.spend, sales: t.sales + r.approvedOrders, pending: t.pending + r.pendingOrders, refused: t.refused + Number(r.refusedOrders || 0), revenue: t.revenue + r.revenue, profit: t.profit + r.profit } : t
  }, { spend: 0, sales: 0, pending: 0, refused: 0, revenue: 0, profit: 0 })
  const tone = (v: number) => (v > 0 ? 'text-good' : v < 0 ? 'text-bad' : '')
  const total = sum(live.groups.flatMap((g) => g.campaigns.map((c) => c.id)))
  const period = from === to ? day(from) : `${day(from)} a ${day(to)}`

  return (
    <Modal wide title={a.name || a.accountId} onClose={onClose}
           description={`${a.prepaid ? 'Pré-pago' : 'Pós-pago'} · ${money(a.balance, a.currency || currency)} ${a.prepaid ? 'disponível' : 'a pagar'}`}>
      <p className="text-xs text-muted">Só as campanhas no ar agora. Resultado de {period}.</p>
      {error && <p role="alert" className="text-sm text-bad">Não foi possível carregar o resultado. As campanhas abaixo estão certas.</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-line pb-4 text-sm sm:grid-cols-4">
        {([['Gasto', money(total.spend, currency), ''], ['Vendas', num(total.sales), ''], ['Lucro', money(total.profit, currency), tone(total.profit)], ['ROAS', total.spend ? ratio(total.revenue / total.spend) : '—', '']] as const).map(([label, value, cls]) => (
          <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className={`mt-0.5 text-base font-semibold tabular-nums ${cls}`}>{rows ? value : '...'}</dd></div>
        ))}
      </dl>
      <ul className="space-y-5">
        {live.groups.map((g) => {
          const t = sum(g.campaigns.map((c) => c.id))
          return (
            <li key={g.offer ?? ''}>
              <div className="flex items-start gap-2.5 text-sm">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${g.offer ? 'bg-good' : 'bg-muted'}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <h3 className="break-words font-medium">{g.offer ?? 'Sem oferta vinculada'}</h3>
                  <p className="text-xs text-muted">{num(g.campaigns.length)} {g.campaigns.length === 1 ? 'campanha' : 'campanhas'}{rows && <> · gasto {money(t.spend, currency)} · {num(t.sales)} {t.sales === 1 ? 'venda' : 'vendas'}{t.pending > 0 && <span className="text-warn"> · {num(t.pending)} {t.pending === 1 ? 'pendente' : 'pendentes'}</span>}{t.refused > 0 && <span className="text-warn"> · {num(t.refused)} {t.refused === 1 ? 'recusada' : 'recusadas'}</span>}</>}</p>
                </div>
                {rows && t.spend + t.revenue > 0 && <span className={`shrink-0 font-semibold tabular-nums ${tone(t.profit)}`}>{money(t.profit, currency)}</span>}
              </div>
              <ul className="ml-[3px] mt-2 border-l border-line pl-4 text-xs">
                {g.campaigns.map((c) => {
                  const r = rows?.get(c.id)
                  return <li key={c.id} className="flex items-baseline gap-3 py-1"><span className="min-w-0 flex-1 truncate" title={c.name}>{c.name}</span>{rows && <span className="shrink-0 tabular-nums text-muted">{r?.spend ? `${money(r.spend, currency)} · ${num(r.approvedOrders)} ${r.approvedOrders === 1 ? 'venda' : 'vendas'}` : 'sem gasto'}{Number(r?.refusedOrders || 0) > 0 && <span className="text-warn"> · {num(r?.refusedOrders)} rec.</span>}</span>}</li>
                })}
              </ul>
              <Link href={g.offer ? `/anuncios?oferta=${encodeURIComponent(g.offer)}&aba=meta` : '/anuncios?aba=vincular'} className="ml-[19px] mt-1.5 inline-block text-xs text-brand hover:underline">{g.offer ? 'Ver campanhas da oferta' : 'Vincular a uma oferta'}</Link>
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
