'use client'

import { useEffect, useState } from 'react'
import { Field, Loading, money, num, pct, ratio, usePanel, useQuery } from '../../components/ui/ui'

const parse = (v: string) => { const n = parseFloat(v.replace(',', '.')); return Number.isFinite(n) ? n : 0 }

/** Ponto de equilibrio da oferta e simulador de escala. Taxas e custo ficam salvos na oferta. */
export default function Breakeven({ offerId }: { offerId: string }) {
  const query = useQuery()
  const { dashboardId } = usePanel()
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [fee, setFee] = useState('')
  const [tax, setTax] = useState('')
  const [cost, setCost] = useState('')
  const [saved, setSaved] = useState('')
  const [scale, setScale] = useState(1)
  const [rise, setRise] = useState(0)

  useEffect(() => {
    if (!query) return
    let active = true
    fetch(`/api/offers/breakeven?${query}&id=${encodeURIComponent(offerId)}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      if (!active) return
      setData(j)
      setFee(j.feePercent == null ? '' : String(j.feePercent).replace('.', ','))
      setTax(j.taxPercent == null ? '' : String(j.taxPercent).replace('.', ','))
      setCost(j.unitCostCents == null ? '' : (j.unitCostCents / 100).toFixed(2).replace('.', ','))
    }).catch((e) => active && setError(e?.message || 'Não foi possível carregar o ponto de equilíbrio.'))
    return () => { active = false }
  }, [query, offerId])

  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={2} />

  const cur = data.currency
  const feeP = parse(fee), taxP = parse(tax), unit = Math.round(parse(cost) * 100)
  const perSale = data.ticket * (1 - (feeP + taxP) / 100) - unit
  const contribution = Math.max(0, perSale * (1 - data.refundRate))
  const roasMin = contribution > 0 ? data.ticket / contribution : null
  const cpa = data.paid ? data.spend / data.paid : null
  const sales = cpa ? (data.spend * scale) / (cpa * (1 + rise / 100)) : 0
  const profit = sales * contribution - data.spend * scale
  const now = cpa ? data.paid * contribution - data.spend : 0

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaved('')
    const res = await fetch('/api/offers/breakeven', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, id: offerId, feePercent: fee.trim() ? feeP : null, taxPercent: tax.trim() ? taxP : null, unitCostCents: cost.trim() ? unit : null }),
    }).catch(() => null)
    setSaved(res?.ok ? 'Salvo.' : 'Não foi possível salvar. Tente novamente.')
  }

  return (
    <section className="card space-y-5 p-4 md:p-5">
      <h3 className="font-semibold">Ponto de equilíbrio e simulador</h3>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        {([
          ['Ticket médio', data.paid ? money(data.ticket, cur) : '—'],
          ['Reembolso e chargeback', pct(data.refundRate)],
          ['CPA máximo de empate', contribution > 0 ? money(contribution, cur) : '—'],
          ['ROAS mínimo de empate', roasMin == null ? '—' : `${ratio(roasMin)}x`],
        ] as const).map(([t, v]) => <div key={t} className="min-w-0 bg-panel px-4 py-3"><dt className="truncate text-sm text-muted">{t}</dt><dd className="mt-0.5 truncate text-lg font-semibold tabular-nums">{v}</dd></div>)}
      </dl>

      <form onSubmit={save} className="grid gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
        <Field label="Taxa da plataforma (%)"><input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="9,9" className="field w-full" /></Field>
        <Field label="Imposto (%)"><input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="6" className="field w-full" /></Field>
        <Field label="Custo por venda"><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0,00" className="field w-full" /></Field>
        <button className="btn btn-primary">Salvar</button>
        {saved && <p role="status" className="text-xs text-muted sm:col-span-4">{saved}</p>}
      </form>
      <p className="-mt-2 text-xs text-muted">Ticket e reembolso do período selecionado. ROAS de empate sobre o valor pago pelo cliente.</p>

      <div className="space-y-4 border-t border-line pt-4">
        <h4 className="text-sm font-medium">Simulador</h4>
        {!cpa ? <p className="text-sm text-muted">Sem vendas com gasto no período para simular.</p> : <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm"><span className="flex justify-between"><span className="text-muted">Multiplicar gasto</span><b className="tabular-nums">{scale}x</b></span><input type="range" min="1" max="10" step="0.5" value={scale} onChange={(e) => setScale(Number(e.target.value))} className="w-full accent-brand" /></label>
            <label className="block space-y-1.5 text-sm"><span className="flex justify-between"><span className="text-muted">CPA sobe</span><b className="tabular-nums">{rise}%</b></span><input type="range" min="0" max="100" step="5" value={rise} onChange={(e) => setRise(Number(e.target.value))} className="w-full accent-brand" /></label>
          </div>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
            {([
              ['Gasto projetado', money(data.spend * scale, cur), ''],
              ['CPA projetado', money(cpa * (1 + rise / 100), cur), cpa * (1 + rise / 100) > contribution ? 'text-bad' : ''],
              ['Vendas projetadas', num(Math.round(sales)), ''],
              ['Lucro projetado', money(Math.round(profit), cur), profit >= 0 ? 'text-good' : 'text-bad'],
            ] as const).map(([t, v, tone]) => <div key={t} className="min-w-0 bg-panel px-4 py-3"><dt className="truncate text-sm text-muted">{t}</dt><dd className={`mt-0.5 truncate text-lg font-semibold tabular-nums ${tone}`}>{v}</dd></div>)}
          </dl>
          <p className="text-xs text-muted">Lucro atual com estas taxas: {money(Math.round(now), cur)}.</p>
        </>}
      </div>
    </section>
  )
}
