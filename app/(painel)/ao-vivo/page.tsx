'use client'

import { useEffect, useState } from 'react'
import { Card, CardGroup, Loading, money, num, usePanel } from '../../components/ui/ui'

const EVERY = 15000

export default function LivePage() {
  const { dashboardId, currency } = usePanel()
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!dashboardId) return
    let active = true
    const load = () => {
      if (document.visibilityState !== 'visible') return
      fetch(`/api/live?dashboardId=${dashboardId}`, { cache: 'no-store' }).then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error)
        if (active) { setData(j); setError('') }
      }).catch((e) => active && setError(e?.message || 'Não foi possível atualizar.'))
    }
    load()
    const timer = window.setInterval(load, EVERY)
    document.addEventListener('visibilitychange', load)
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [dashboardId])

  if (!data) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading rows={2} />
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className="h-2 w-2 animate-pulse rounded-full bg-good" aria-hidden="true" />
        Atualiza a cada 15 segundos · última leitura {new Date(data.at).toLocaleTimeString('pt-BR')}
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <CardGroup className="grid-cols-2 xl:grid-cols-4">
        <Card label="Visitantes (5 min)" value={num(data.visitors5)} hint="Pessoas distintas na página" />
        <Card label="Visitantes (15 min)" value={num(data.visitors15)} />
        <Card label="Checkouts iniciados (15 min)" value={num(data.checkouts15)} hint={`${num(data.checkouts5)} nos últimos 5 min`} />
        <Card label="Vendas entrando (15 min)" value={num(data.sales15)} hint={`${money(data.revenue15, currency)} líquidos · ${num(data.sales5)} nos últimos 5 min`} tone={data.sales15 ? 'good' : undefined} />
      </CardGroup>
    </div>
  )
}
