'use client'

import type { OrderGroupRow } from '@/lib/repo/metrics'
import { useEffect, useState } from 'react'
import { CopyBox, Loading, money, num, pct, ratio, useQuery } from '../../components/ui/ui'

const METHODS: Record<string, string> = { credit_card: 'Cartão', pix: 'Pix', boleto: 'Boleto', bank_slip: 'Boleto', billet: 'Boleto', paypal: 'PayPal', outro: 'Outro' }
let regions: Intl.DisplayNames | null = null
const country = (code: string) => {
  if (!/^[A-Z]{2}$/.test(code)) return code || 'Não informado'
  try { return (regions ??= new Intl.DisplayNames('pt-BR', { type: 'region' })).of(code) ?? code } catch { return code }
}
const HIGH_REFUND = 0.15

function Block({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return <section className="card min-w-0 p-4 md:p-5"><div className="mb-4 flex items-baseline justify-between gap-3"><h3 className="font-semibold">{title}</h3>{aside && <span className="text-sm text-muted">{aside}</span>}</div>{children}</section>
}

type BreakdownData = {
  countries: { country: string; spend: number; revenue: number; sales: number; profit: number; roas: number | null }[]
  hasSpend: boolean
  ads: { id: string; name: string; sales: number; refunded: number; chargedback: number }[]
  byCountry: OrderGroupRow[]
  byMethod: OrderGroupRow[]
}

/** ROAS e lucro por pais, paises para excluir e reembolso/chargeback por anuncio, pais e pagamento. */
export default function Breakdown({ currency }: { currency: string }) {
  const query = useQuery()
  const [data, setData] = useState<BreakdownData | null>(null)
  const [error, setError] = useState('')
  const [minSpend, setMinSpend] = useState('50')
  useEffect(() => {
    if (!query) return
    let active = true
    fetch(`/api/metrics/breakdown?${query}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      if (active) { setData(j); setError('') }
    }).catch((e) => active && setError(e?.message || 'Não foi possível carregar os detalhes por país.'))
    return () => { active = false }
  }, [query])

  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={2} />
  const min = (parseFloat(minSpend.replace(',', '.')) || 0) * 100
  const exclude = data.countries.filter((c) => c.profit < 0 && (c.roas ?? 0) < 1 && c.spend >= min && c.spend > 0)
  const rate = (r: { sales: number; refunded: number; chargedback: number }) => (Number(r.sales) ? (Number(r.refunded) + Number(r.chargedback)) / Number(r.sales) : 0)

  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Block title="Gasto, lucro e ROAS por país" aside={!data.hasSpend ? 'Gasto por país ainda não sincronizado' : undefined}>
          {!data.countries.length ? <p className="text-sm text-muted">Nenhum gasto ou venda por país no período.</p> : (
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th className="py-1.5 pr-3 font-normal">País</th><th className="px-2 text-right font-normal">Gasto</th><th className="px-2 text-right font-normal">Vendas</th><th className="px-2 text-right font-normal">Lucro</th><th className="pl-2 text-right font-normal">ROAS</th></tr></thead>
                <tbody className="divide-y divide-line/60">
                  {data.countries.map((c) => (
                    <tr key={c.country}>
                      <td className="max-w-40 truncate py-2 pr-3" title={country(c.country)}>{country(c.country)}</td>
                      <td className="px-2 text-right tabular-nums">{money(c.spend, currency)}</td>
                      <td className="px-2 text-right tabular-nums">{num(c.sales)}</td>
                      <td className={`px-2 text-right tabular-nums ${c.profit >= 0 ? 'text-good' : 'text-bad'}`}>{money(c.profit, currency)}</td>
                      <td className={`pl-2 text-right font-semibold tabular-nums ${c.roas == null ? 'text-muted' : c.roas >= 1 ? 'text-good' : 'text-bad'}`}>{c.roas == null ? '—' : `${ratio(c.roas)}x`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Block>
        <Block title="Países para excluir" aside={<label className="flex items-center gap-2">Gasto mín. <input inputMode="decimal" aria-label="Gasto mínimo" value={minSpend} onChange={(e) => setMinSpend(e.target.value)} className="field h-8 w-20" /></label>}>
          {!exclude.length ? <p className="text-sm text-muted">Nenhum país com prejuízo, ROAS abaixo de 1 e gasto acima do mínimo.</p> : <>
            <ul className="mb-3 space-y-1.5 text-sm">
              {exclude.map((c) => <li key={c.country} className="flex justify-between gap-3"><span className="truncate">{country(c.country)} <span className="text-muted">({c.country})</span></span><span className="tabular-nums text-bad">{money(c.profit, currency)}</span></li>)}
            </ul>
            <CopyBox text={exclude.map((c) => c.country).join(', ')} />
            <p className="mt-2 text-xs text-muted">Cole em “países excluídos” ao subir campanhas.</p>
          </>}
        </Block>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Block title="Reembolso e chargeback por anúncio" aside={`Alerta acima de ${pct(HIGH_REFUND, 0)}`}>
          {!data.ads.length ? <p className="text-sm text-muted">Anúncios com menos de 3 vendas no período não entram.</p> : (
            <ul className="max-h-80 divide-y divide-line/60 overflow-y-auto">
              {data.ads.map((a) => (
                <li key={a.id} className="flex items-center gap-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate" title={a.name}>{a.name}</span><span className="block text-xs text-muted">{num(a.sales)} vendas · {num(a.refunded)} reembolsos · {num(a.chargedback)} chargebacks</span></span>
                  <span className={`font-semibold tabular-nums ${rate(a) >= HIGH_REFUND ? 'text-bad' : ''}`}>{pct(rate(a))}</span>
                </li>
              ))}
            </ul>
          )}
        </Block>
        <div className="space-y-5">
          <Problems title="Por país" rows={data.byCountry} name={(k) => country(k)} />
          <Problems title="Por meio de pagamento" rows={data.byMethod} name={(k) => METHODS[k] ?? k.replace(/_/g, ' ')} />
        </div>
      </div>
    </div>
  )
}

function Problems({ title, rows, name }: { title: string; rows: OrderGroupRow[]; name: (key: string) => string }) {
  return (
    <Block title={`Reembolso, chargeback e recusa ${title.toLowerCase()}`}>
      {!rows.length ? <p className="text-sm text-muted">Sem pedidos suficientes no período.</p> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="py-1 font-normal">{title.replace('Por ', '')}</th><th className="text-right font-normal">Reemb.</th><th className="text-right font-normal">Charge.</th><th className="text-right font-normal">Recusa</th></tr></thead>
          <tbody className="divide-y divide-line/60">
            {rows.slice(0, 8).map((r) => (
              <tr key={r.key}>
                <td className="max-w-32 truncate py-1.5">{name(String(r.key))}</td>
                <td className="text-right tabular-nums">{pct(Number(r.sales) ? Number(r.refunded) / Number(r.sales) : 0)}</td>
                <td className="text-right tabular-nums">{pct(Number(r.sales) ? Number(r.chargedback) / Number(r.sales) : 0)}</td>
                <td className="text-right tabular-nums">{pct(Number(r.total) ? Number(r.refused) / Number(r.total) : 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Block>
  )
}
