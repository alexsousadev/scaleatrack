'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { cachedJson } from '../../components/cached-json'
import Icon from '../../components/icons'
import { Loading, num, usePanel } from '../../components/ui'
import OfferDetail from './detail'
import { OfferForm, STEPS, doneCount, type OffersData } from './shared'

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
  return <OfferList data={data.value} onCreated={async (newId) => { await load(); router.push(`/ofertas?id=${newId}`) }} />
}

function OfferList({ data, onCreated }: { data: OffersData; onCreated: (id: string) => Promise<void> }) {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('recent')
  const [creating, setCreating] = useState<string | null>(null)
  const taken = new Set(data.offers.flatMap((o) => o.products))
  const loose = data.products.filter((p) => !p.bump && !taken.has(p.name))
  const rows = data.offers
    .filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'pt-BR') : sort === 'todo' ? doneCount(a) - doneCount(b) : 0))

  return (
    <div className="space-y-5">
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto min-w-[12rem]">
            <h2 className="font-semibold">Escolha a oferta para configurar</h2>
            <p className="text-sm text-muted">Cada oferta tem o próprio pixel, script e links de checkout.</p>
          </div>
          {data.offers.length > 0 && <>
            <input type="search" aria-label="Buscar oferta" placeholder="Buscar oferta" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full sm:w-52" />
            <select aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value)} className="field">
              <option value="recent">Mais recentes</option><option value="todo">Para configurar</option><option value="name">Nome</option>
            </select>
          </>}
          <button onClick={() => setCreating('')} className="btn btn-primary"><Icon name="plus" /> Nova oferta</button>
        </div>

        {rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted">{data.offers.length ? 'Nenhuma oferta com esse nome.' : 'Nenhuma oferta cadastrada. Crie a primeira para ligar pixel, página e vendas.'}</p>
        ) : (
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {rows.map((o) => {
              const done = doneCount(o)
              return (
                <li key={o.id}>
                  <Link href={`/ofertas?id=${o.id}`} className="flex h-full min-h-36 flex-col rounded-lg border border-line bg-ink/40 transition-colors hover:border-brand/60">
                    <span className="flex flex-1 flex-col items-start justify-between gap-4 p-4">
                      <span className="line-clamp-2 font-medium" title={o.name}>{o.name}</span>
                      <span className={`tag ${done === STEPS.length ? 'bg-good/15 text-good' : 'bg-warn/15 text-warn'}`}>{done === STEPS.length ? 'Configurada' : `${done} de ${STEPS.length} etapas`}</span>
                    </span>
                    <span className="border-t border-line px-4 py-2.5 text-xs text-muted">{o.pixel ? <>Pixel <span className="tabular-nums text-fg">{o.pixel.id}</span></> : 'Sem pixel próprio'}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {loose.length > 0 && (
        <section className="card p-4 md:p-5">
          <h2 className="font-semibold">Produtos vendidos sem oferta</h2>
          <p className="text-sm text-muted">Já chegaram vendas destes. Clique para cadastrar a oferta.</p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {loose.slice(0, 24).map((p) => (
              <li key={p.name} className="max-w-full">
                <button onClick={() => setCreating(p.name)} className="btn h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-left font-normal"><Icon name="plus" /> <span>{p.name} <span className="text-muted">{num(p.sales)}</span></span></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {creating !== null && <OfferForm suggestions={loose.map((p) => p.name)} initialProduct={creating} onClose={() => setCreating(null)} onSaved={(id) => onCreated(id!)} />}
    </div>
  )
}
