'use client'

import Link from 'next/link'
import { errMessage } from '@/lib/errors'
import { useEffect, useState } from 'react'
import { cachedJson, clearCachedJson } from '../../components/ui/cached-json'
import LinkOffer from '../../components/features/link-offer'
import Icon from '../../components/ui/icons'
import { decimal, money, num, pct, useQuery } from '../../components/ui/ui'
import { AnalyzeAllOffers } from './analyze'
import PageLink from '../../components/ui/page-link'
import { hostingerWebsite } from '@/lib/hostinger'
import JoinOffers, { joinable } from './join'
import { OfferForm, doneCount, stepsFor, sendOffer, type OfferRow, type OffersData } from './shared'

type Result = { revenue: number; spend: number; profit: number; sales: number; pending?: number; refused?: number; roas: number | null }
type Results = { currency: string; results: Record<string, Result>; query: string }

const SORTS = {
  profit: 'Maior lucro', loss: 'Maior prejuízo', revenue: 'Maior faturamento', spend: 'Maior gasto', recent: 'Mais recentes', todo: 'Para configurar', name: 'Nome',
} as const
type Sort = keyof typeof SORTS
const VIEW_KEY = 'rt_offers_view'

export default function OfferList({ dashboardId, data, reload, onCreated }: { dashboardId: string; data: OffersData; reload: () => Promise<void>; onCreated: (id: string) => Promise<void> }) {
  const query = useQuery()
  const [res, setRes] = useState<Results | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('profit')
  const [status, setStatus] = useState('')
  const [view, setView] = useState('cards')
  const [creating, setCreating] = useState(false)
  const [linking, setLinking] = useState('')
  const [joining, setJoining] = useState('')
  const joinTarget = data.offers.find((o) => o.id === joining)
  /** Status recem-trocado, enquanto a gravacao nao volta. */
  const [changed, setChanged] = useState<Record<string, OfferRow['status']>>({})

  useEffect(() => { try { if (localStorage.getItem(VIEW_KEY) === 'list') setView('list') } catch {} }, [])
  useEffect(() => {
    if (!query) return
    let active = true
    const load = (force = false) => cachedJson(`/api/offers/results?${query}`, (j) => { if (active) { setRes({ ...j, query }); setError('') } }, { force })
      .catch(() => active && setError('Não foi possível carregar os resultados. Os cadastros continuam disponíveis.'))
    void load()
    const sync = () => void load(true)
    window.addEventListener('scaletrack:meta-sync', sync)
    return () => { active = false; window.removeEventListener('scaletrack:meta-sync', sync) }
  }, [query])

  const ready = res?.query === query
  const currency = res?.currency ?? 'BRL'
  const resultOf = (o: OfferRow) => (ready ? res!.results[o.id] : undefined)
  const statusOf = (o: OfferRow) => changed[o.id] ?? o.status
  const inStatus = (id: string) => data.offers.filter((o) => !id || statusOf(o) === id)

  const scope = inStatus(status)
  const moved = scope.map(resultOf).filter((r): r is Result => !!r && (r.spend > 0 || r.sales > 0))
  const positive = moved.filter((r) => r.profit >= 0).length
  const still = scope.length - moved.length

  const taken = new Set(data.offers.flatMap((o) => o.products))
  const loose = data.products.filter((p) => !p.bump && !taken.has(p.name))
  const value = (o: OfferRow) => {
    const r = resultOf(o)
    // Sem movimento fica no fim em qualquer ordem por valor.
    if (!r) return -Infinity
    return sort === 'loss' ? -r.profit : sort === 'revenue' ? r.revenue : sort === 'spend' ? r.spend : r.profit
  }
  const rows = scope.filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => {
    if (sort === 'recent') return 0
    if (sort === 'name') return a.name.localeCompare(b.name, 'pt-BR')
    if (sort === 'todo') return doneCount(a) - doneCount(b)
    const x = value(a), y = value(b)
    return x === y ? 0 : y - x
  })

  async function change(o: OfferRow, next: OfferRow['status']) {
    setChanged((c) => ({ ...c, [o.id]: next }))
    try {
      await sendOffer('PATCH', { dashboardId, id: o.id, status: next })
      clearCachedJson()
      await reload()
    } catch (e) { setError(errMessage(e)) }
    setChanged(({ [o.id]: _, ...rest }) => rest)
  }
  const show = (v: string) => { setView(v); try { localStorage.setItem(VIEW_KEY, v) } catch {} }

  return (
    <div className="space-y-5">
      {data.offers.length > 0 && (
        <section aria-label="Resumo das ofertas" aria-busy={!ready}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Share label="Ofertas positivas" count={positive} total={moved.length} ready={ready} tone="good" />
            <Share label="Ofertas negativas" count={moved.length - positive} total={moved.length} ready={ready} tone="bad" />
          </div>
          {ready && still > 0 && <p className="mt-3 text-sm text-muted">{num(still)} {still === 1 ? 'oferta' : 'ofertas'} sem venda nem gasto no período, fora desta conta.</p>}
        </section>
      )}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}

      {data.offers.length > 0 && (
        <div role="radiogroup" aria-label="Status" className="flex flex-wrap gap-2">
          {([['', 'Todas'], ['active', 'Ativas'], ['paused', 'Em pausa']] as const).map(([id, label]) => (
            <button key={id} role="radio" aria-checked={status === id} onClick={() => setStatus(id)}
                    className={`flex h-9 items-center gap-2 rounded-full border pl-3.5 pr-2 text-sm transition-colors ${status === id ? 'border-brand bg-brand/15 text-fg' : 'border-line text-muted hover:text-fg'}`}>
              {label}<span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs tabular-nums ${status === id ? 'bg-accent text-white' : 'bg-panel-2'}`}>{num(inStatus(id).length)}</span>
            </button>
          ))}
        </div>
      )}

      {data.offers.some((o) => o.status === 'active') && (
        <div className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <div className="mr-auto text-sm"><span className="font-medium">Análise do dia com IA</span><span className="text-muted"> · todas as ofertas ativas, hoje x ontem</span></div>
          <AnalyzeAllOffers offers={data.offers} />
        </div>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-3">
        {data.offers.length > 0 ? <>
          <div className="relative w-full min-w-0 md:w-auto md:flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input type="search" aria-label="Buscar oferta" placeholder="Buscar oferta pelo nome" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full pl-9" />
          </div>
          <select aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="field min-w-0 flex-1 md:flex-none">
            {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <div role="group" aria-label="Exibição" className="flex rounded-lg border border-line bg-ink p-0.5">
            {([['cards', 'Cartões', 'grid'], ['list', 'Lista', 'list']] as const).map(([id, label, icon]) => (
              <button key={id} aria-pressed={view === id} onClick={() => show(id)} className="chip gap-2"><Icon name={icon} /><span className="sr-only sm:not-sr-only">{label}</span></button>
            ))}
          </div>
        </> : <p className="mr-auto px-1 text-sm text-muted">Crie a primeira oferta para ligar pixel, página e vendas.</p>}
        <button onClick={() => setCreating(true)} className="btn btn-primary w-full sm:w-auto"><Icon name="plus" /> Nova oferta</button>
      </div>

      {data.offers.length > 0 && rows.length === 0 && <p className="card px-6 py-12 text-center text-sm text-muted">{search ? 'Nenhuma oferta com esse nome.' : 'Nenhuma oferta com esse status.'}</p>}
      {rows.length > 0 && (view === 'cards' ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rows.map((o) => <OfferCard key={o.id} offer={o} result={resultOf(o)} ready={ready} currency={currency} status={statusOf(o)} onStatus={(s) => change(o, s)} similar={joinable(o, data).filter((i) => i.similar).length} onJoin={() => setJoining(o.id)} />)}
        </ul>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-muted">
              {['Oferta', 'Status', 'Lucro', 'Faturamento', 'Gasto', 'ROAS', 'Margem', 'Vendas', 'Página'].map((h, i) => <th key={h} className={`whitespace-nowrap px-4 py-3 font-medium ${i > 1 ? 'text-right' : ''}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((o) => {
                const r = resultOf(o)
                const editPage = hostingerWebsite(o.pageUrl, o.adLanding)
                return (
                  <tr key={o.id} className="border-b border-line/60 last:border-0 hover:bg-panel-2/50">
                    <td className="px-4 py-2.5"><Link href={`/ofertas?id=${o.id}`} className="block w-48 truncate font-medium hover:underline md:w-72" title={o.name}>{o.name}</Link><PageLink url={o.pageUrl} fallback={o.adLanding} className="w-48 md:w-72" /></td>
                    <td className="px-4 py-2.5"><Status value={statusOf(o)} name={o.name} onChange={(s) => change(o, s)} /></td>
                    <td className={`whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums ${tone(r?.profit)}`}>{r ? money(r.profit, currency) : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{r ? money(r.revenue, currency) : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{r ? money(r.spend, currency) : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{r?.roas != null ? `${decimal(r.roas, 2)}x` : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{pct(margin(r), 0)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{r ? <>{num(r.sales)}{Number(r.refused || 0) > 0 && <span className="ml-1.5 text-xs text-warn" title="Tentativas recusadas no checkout">{num(r.refused)} rec.</span>}</> : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {editPage ? (
                        <a href={editPage.url} target="_blank" rel="noopener noreferrer" title={`Abrir ${editPage.site} na Hostinger`} className="btn h-8 px-2.5 text-xs">
                          <Icon name="edit" className="h-3.5 w-3.5" /> Editar página
                        </a>
                      ) : <span className="text-muted">—</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}

      {loose.length > 0 && (
        <section className="card p-4 md:p-5">
          <h2 className="font-semibold">Produtos vendidos sem oferta</h2>
          <p className="text-sm text-muted">Já chegaram vendas destes. Clique para vincular a uma oferta ou criar outra.</p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {loose.slice(0, 24).map((p) => (
              <li key={p.name} className="max-w-full">
                <button onClick={() => setLinking(p.name)} className="btn h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-left font-normal"><Icon name="plus" /> <span>{p.name} <span className="text-muted">{num(p.sales)}</span></span></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {linking && <LinkOffer product={linking} onClose={() => setLinking('')} onDone={reload} />}
      {joinTarget && <JoinOffers key={joinTarget.id} offer={joinTarget} data={data} dashboardId={dashboardId} onClose={() => setJoining('')} onSaved={reload} />}
      {creating && <OfferForm onClose={() => setCreating(false)} onSaved={(id) => onCreated(id!)} />}
    </div>
  )
}

const margin = (r?: Result) => (r && r.revenue > 0 ? r.profit / r.revenue : null)
const tone = (v?: number | null) => (v == null ? 'text-muted' : v >= 0 ? 'text-good' : 'text-bad')

function Share({ label, count, total, ready, tone }: { label: string; count: number; total: number; ready: boolean; tone: 'good' | 'bad' }) {
  const share = total ? count / total : 0
  const c = tone === 'good' ? { box: 'border-good/30 bg-good/[0.07]', text: 'text-good', bar: 'bg-good', track: 'bg-good/15' } : { box: 'border-bad/30 bg-bad/[0.07]', text: 'text-bad', bar: 'bg-bad', track: 'bg-bad/15' }
  return (
    <div className={`rounded-xl border p-4 md:p-5 ${c.box}`}>
      <p className={`text-sm font-medium ${c.text}`}>{label}</p>
      <div className={`mt-2 flex items-baseline justify-between gap-3 transition-opacity ${ready ? '' : 'opacity-40'}`}>
        <p><span className={`text-4xl font-semibold tabular-nums ${c.text}`}>{ready ? num(count) : '–'}</span> <span className="text-muted">de {ready ? num(total) : '–'}</span></p>
        <p className={`text-xl font-semibold tabular-nums ${c.text}`}>{ready && total ? pct(share, 0) : '—'}</p>
      </div>
      <div className={`mt-4 h-1.5 overflow-hidden rounded-full ${c.track}`} aria-hidden="true"><div className={`h-full origin-left rounded-full transition-transform duration-500 ease-out ${c.bar}`} style={{ transform: `scaleX(${ready ? share : 0})` }} /></div>
    </div>
  )
}

function Status({ value, name, onChange }: { value: OfferRow['status']; name: string; onChange: (s: OfferRow['status']) => void }) {
  const on = value === 'active'
  return (
    <span className={`relative inline-flex h-8 items-center gap-1.5 rounded-full border pl-3 pr-2 text-xs font-medium ${on ? 'border-good/40 bg-good/10 text-good' : 'border-line bg-panel-2 text-muted'} focus-within:outline focus-within:outline-2 focus-within:outline-brand`}>
      {on ? 'Ativa' : 'Em pausa'}<Icon name="chevron" className="h-3.5 w-3.5" />
      <select aria-label={`Status de ${name}`} value={value} onChange={(e) => onChange(e.target.value as OfferRow['status'])} className="absolute inset-0 w-full cursor-pointer bg-panel text-base text-fg opacity-0">
        <option value="active">Ativa</option><option value="paused">Em pausa</option>
      </select>
    </span>
  )
}

function OfferCard({ offer: o, result: r, ready, currency, status, onStatus, similar, onJoin }: { similar: number; onJoin: () => void; offer: OfferRow; result?: Result; ready: boolean; currency: string; status: OfferRow['status']; onStatus: (s: OfferRow['status']) => void }) {
  const done = doneCount(o)
  const joined = o.merged.length + o.linked.length
  const editPage = hostingerWebsite(o.pageUrl, o.adLanding)
  const cells: [string, string, string][] = [
    ['Faturamento', money(r?.revenue, currency), r ? 'text-sky' : 'text-muted'],
    ['Gasto com anúncio', money(r?.spend, currency), r ? 'text-warn' : 'text-muted'],
    ['ROAS', r?.roas != null ? `${decimal(r.roas, 2)}x` : '—', r?.roas != null ? tone(r.profit) : 'text-muted'],
    ['Margem', pct(margin(r), 0), tone(margin(r))],
  ]
  return (
    <li className={`card flex flex-col overflow-hidden transition-colors hover:border-brand/60 ${status === 'paused' ? 'opacity-75' : ''}`}>
      <div className="flex flex-1 flex-col p-4 md:p-5">
        <div className="flex items-center justify-between gap-2">
          <Status value={status} name={o.name} onChange={onStatus} />
          {done < stepsFor(o).length && <span className="tag rounded-full bg-warn/15 py-1 text-warn">{done} de {stepsFor(o).length} etapas</span>}
        </div>
        <h2 className="mt-3 line-clamp-2 min-h-12 font-semibold" title={o.name}><Link href={`/ofertas?id=${o.id}`} className="hover:underline">{o.name}</Link></h2>
        <PageLink url={o.pageUrl} fallback={o.adLanding} className="mt-1" />
        <div className={`mt-3 transition-opacity ${ready ? '' : 'opacity-40'}`}>
          <p className="text-sm text-muted">Lucro</p>
          <p className={`text-3xl font-semibold tabular-nums ${tone(r?.profit)}`}>{r ? money(r.profit, currency) : '—'}</p>
          <p className="mt-0.5 text-xs text-muted">{joined > 0 && `${num(joined + 1)} juntas · `}{r ? <>{num(r.sales)} {r.sales === 1 ? 'venda' : 'vendas'} no período{Number(r.refused || 0) > 0 && <span className="text-warn"> · {num(r.refused)} {Number(r.refused) === 1 ? 'recusada' : 'recusadas'}</span>}</> : ready ? 'Sem venda nem gasto no período' : 'Carregando...'}</p>
        </div>
      </div>
      <dl className={`grid grid-cols-2 gap-px border-y border-line bg-line transition-opacity ${ready ? '' : 'opacity-40'}`}>
        {cells.map(([label, value, cls]) => <div key={label} className="bg-panel px-4 py-3 md:px-5"><dt className="text-xs text-muted">{label}</dt><dd className={`mt-0.5 font-semibold tabular-nums ${cls}`}>{value}</dd></div>)}
      </dl>
      <div className="grid grid-cols-2 gap-2 p-3">
        <Link href={`/ofertas?id=${o.id}`} className="btn btn-primary"><Icon name="settings" /> Gerenciar</Link>
        <Link href={`/anuncios?oferta=${encodeURIComponent(o.name)}&aba=meta`} className="btn"><Icon name="campaigns" /> Tráfego</Link>
        {editPage && (
          <a href={editPage.url} target="_blank" rel="noopener noreferrer" title={`Abrir ${editPage.site} na Hostinger`} className="btn col-span-2">
            <Icon name="edit" /> Editar página <Icon name="external" className="h-3.5 w-3.5 text-muted" />
          </a>
        )}
        <button type="button" onClick={onJoin} className={`btn col-span-2 ${similar ? 'border-brand/60 text-brand' : ''}`}>{similar ? `Juntar com ${num(similar)} ${similar === 1 ? 'parecida' : 'parecidas'}` : joined ? 'Juntar ou separar' : 'Juntar com outra oferta'}</button>
      </div>
    </li>
  )
}
