'use client'

import { useEffect, useState } from 'react'
import { cachedJson } from '../../components/ui/cached-json'
import { Loading, Table, money, num, ratio, usePanel, useQuery } from '../../components/ui/ui'

const GROUPS = [
  { id: 'utmCampaign', label: 'Campanha' },
  { id: 'utmMedium', label: 'Conjunto' },
  { id: 'utmContent', label: 'Anúncio' },
  { id: 'utmSource', label: 'Origem' },
  { id: 'utmTerm', label: 'Posicionamento' },
  { id: 'src', label: 'src' },
]

export default function UtmsPage() {
  const query = useQuery()
  const { currency } = usePanel()
  const [groupBy, setGroupBy] = useState('utmCampaign')
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!query) return
    setLoading(true)
    let active = true
    cachedJson(`/api/metrics/utms?${query}&groupBy=${groupBy}`, (j) => { if (active) { setRows(j.results || []); setLoading(false) } })
      .catch(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [query, groupBy])

  return (
    <div className="space-y-4">
      <div className="tabs" role="tablist" aria-label="Agrupar por">
        {GROUPS.map((g) => (
          <button key={g.id} role="tab" aria-selected={groupBy === g.id} onClick={() => setGroupBy(g.id)} className="tab">{g.label}</button>
        ))}
      </div>

      {loading ? (
        <Loading rows={5} />
      ) : (
        <Table
          rows={rows}
          empty="Nenhuma venda com UTM nesse período."
          columns={[
            { key: 'value', label: 'Valor da UTM', render: (r) => <span className="truncate block max-w-[280px]" title={r.value}>{r.value}</span> },
            { key: 'spend', label: 'Gasto', align: 'right', render: (r) => money(r.spend, currency) },
            { key: 'revenue', label: 'Faturamento', align: 'right', render: (r) => money(r.revenue, currency) },
            { key: 'profit', label: 'Lucro', align: 'right', render: (r) => <span className={r.profit >= 0 ? 'text-good' : 'text-bad'}>{money(r.profit, currency)}</span> },
            { key: 'roas', label: 'ROAS', align: 'right', render: (r) => ratio(r.roas) },
            { key: 'approvedOrders', label: 'Aprovadas', align: 'right', render: (r) => num(r.approvedOrders) },
            { key: 'pendingOrders', label: 'Pendentes', align: 'right', render: (r) => num(r.pendingOrders) },
            { key: 'refusedOrders', label: 'Recusadas', align: 'right', render: (r) => <span className={Number(r.refusedOrders || 0) > 0 ? 'font-medium text-warn' : ''}>{num(r.refusedOrders)}</span> },
            { key: 'cpa', label: 'CPA', align: 'right', render: (r) => (r.cpa == null ? '—' : money(r.cpa, currency)) },
            { key: 'averageTicket', label: 'Ticket', align: 'right', render: (r) => money(r.averageTicket, currency) },
          ]}
        />
      )}
    </div>
  )
}
