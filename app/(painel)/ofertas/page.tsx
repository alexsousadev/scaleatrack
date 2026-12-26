'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { cachedJson } from '../../components/ui/cached-json'
import { Loading, usePanel } from '../../components/ui/ui'
import OfferDetail from './detail'
import OfferList from './list'
import type { OffersData } from './shared'

export default function OffersPage() {
  return <Suspense fallback={<Loading rows={4} />}><Offers /></Suspense>
}

function Offers() {
  const { dashboardId } = usePanel()
  const router = useRouter()
  const id = useSearchParams().get('id')
  const [data, setData] = useState<{ for: string; value: OffersData } | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!dashboardId) return
    try {
      await cachedJson(`/api/offers?dashboardId=${dashboardId}`, (j) => setData({ for: dashboardId, value: j }))
      setError('')
    } catch {
      setError('Não foi possível carregar as ofertas. Recarregue a página.')
    }
  }, [dashboardId])
  useEffect(() => { void load() }, [load])

  if (error) return <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
  // Ao trocar de operacao, nao mostra as ofertas da anterior.
  if (!data || data.for !== dashboardId) return <Loading rows={4} />
  const offer = data.value.offers.find((o) => o.id === id)
  if (offer) return <OfferDetail key={offer.id} offer={offer} data={data.value} reload={load} />
  return <OfferList dashboardId={dashboardId} data={data.value} reload={load} onCreated={async (newId) => { await load(); router.push(`/ofertas?id=${newId}`) }} />
}
