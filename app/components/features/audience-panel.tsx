'use client'

import { useEffect, useState } from 'react'
import type { audienceInsights } from '@/lib/audience'
import { Loading, Table, num, pct, useQuery } from '../ui/ui'

type AudienceData = Awaited<ReturnType<typeof audienceInsights>>

/** Dispositivo, parcelamento, Pix por hora e tempo ate a compra. Sem offer, mostra a operacao toda. */
export default function AudiencePanel({ offer }: { offer?: string }) {
  const query = useQuery()
  const [data, setData] = useState<AudienceData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!query) return
    let active = true
    setError('')
    fetch(`/api/metrics/audience?${query}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      if (active) setData(j)
    }).catch((e) => active && setError(e?.message || 'Não foi possível carregar o raio-X.'))
    return () => { active = false }
  }, [query, offer])

  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={3} />
  const pix = data.pix
  const maxPix = Math.max(1, ...pix.hours.map((h) => h.generated))
  const maxSales = Math.max(1, ...data.timeToPurchase.map((b) => b.sales))
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div><h3 className="font-semibold">Raio-X de dispositivo e navegador</h3><p className="text-sm text-muted">Visitantes únicos pelo primeiro acesso no período. Navegador interno do Instagram e do Facebook costuma converter menos.</p></div>
        <Table rows={data.devices.map((d) => ({ ...d, id: `${d.os}${d.browser}` }))} empty="Nenhuma visita com dispositivo no período." columns={[
          { key: 'os', label: 'Sistema' },
          { key: 'browser', label: 'Navegador' },
          { key: 'visitors', label: 'Visitantes', align: 'right', render: (d) => num(d.visitors) },
          { key: 'ic', label: 'IC', align: 'right', render: (d) => `${num(d.ic)} (${pct(d.icRate)})` },
          { key: 'sales', label: 'Vendas', align: 'right', render: (d) => num(d.sales) },
          { key: 'conversion', label: 'Conversão', align: 'right', render: (d) => pct(d.conversion) },
        ]} />
      </section>

      <section className="space-y-3">
        <div><h3 className="font-semibold">Parcelamento no cartão</h3><p className="text-sm text-muted">Vendas aprovadas no cartão por número de parcelas.</p></div>
        <Table rows={data.installments.map((p) => ({ ...p, id: p.parcels }))} empty="Nenhuma venda no cartão no período." columns={[
          { key: 'parcels', label: 'Parcelas', render: (p) => `${p.parcels}x` },
          { key: 'sales', label: 'Vendas', align: 'right', render: (p) => num(p.sales) },
          { key: 'share', label: 'Participação', align: 'right', render: (p) => pct(p.share, 0) },
        ]} />
      </section>

      <section className="card space-y-3 p-4 md:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-semibold">Pix gerado e pago por hora</h3>
          <span className="text-sm text-muted">{num(pix.paid)} de {num(pix.generated)} pagos ({pix.generated ? pct(pix.paid / pix.generated, 0) : '—'})</span>
        </div>
        {pix.generated === 0 ? <p className="py-4 text-center text-sm text-muted">Nenhum Pix gerado no período.</p> : (
          <div className="overflow-x-auto">
            <div className="flex h-32 min-w-[36rem] items-end gap-1" role="img" aria-label="Pix gerado e pago por hora do dia">
              {pix.hours.map((h) => (
                <div key={h.hour} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${h.hour}h: ${h.paid} pagos de ${h.generated} gerados${h.generated ? ` (${pct(h.paid / h.generated, 0)})` : ''}`}>
                  <div className="relative w-full rounded-t bg-panel-2" style={{ height: `${(h.generated / maxPix) * 100}%` }}>
                    <div className="absolute inset-x-0 bottom-0 rounded-t bg-good/70" style={{ height: `${h.generated ? (h.paid / h.generated) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex min-w-[36rem] gap-1 text-[10px] tabular-nums text-muted">{pix.hours.map((h) => <span key={h.hour} className="flex-1 text-center">{h.hour}</span>)}</div>
            <p className="mt-2 text-xs text-muted">Barra total = Pix gerado; verde = parte que foi paga. Hora no fuso da operação.</p>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div><h3 className="font-semibold">Tempo até a compra</h3><p className="text-sm text-muted">Da primeira visita do comprador até o pedido pago.</p></div>
        <div className="card space-y-3 p-4 md:p-5">
          {data.timeToPurchase.map((b) => (
            <div key={b.id} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm">
              <span className="text-muted">{b.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-ink" aria-hidden="true"><span className="block h-full rounded-full bg-brand" style={{ width: `${(b.sales / maxSales) * 100}%` }} /></span>
              <span className="text-right tabular-nums">{num(b.sales)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
